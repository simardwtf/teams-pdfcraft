// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_PDF_BYTES, PdfValidationError } from "../pdf-safety";
import { GRAPH_BASE_URL } from "./client";
import { MAX_NAME_ATTEMPTS } from "./naming";
import { SaveNameExhaustedError, SaveNameTooLongError, UPLOAD_CHUNK_BYTES, saveSignedCopy, uploadSessionPath } from "./save";
import { GraphError } from "./errors";
import { type RecordedCall, bufferFrom, fakeGraph, graphErrorResponse, jsonResponse, pdfBuffer } from "./testing";
import type { SourceSnapshot } from "./types";

const SOURCE: SourceSnapshot = {
  driveId: "drive-1",
  id: "SOURCE-ITEM-ID",
  parentId: "PARENT-FOLDER-ID",
  name: "Contract.PDF",
  eTag: '"{ABC},3"',
  size: 1234,
  lastModifiedDateTime: "2026-11-30T12:00:00Z",
};
const UPLOAD_URL = "https://tenant.sharepoint.com/_api/v2.0/drives/drive-1/items/upload-session?tempauth=xyz";
const SESSION_RE = /\/drives\/drive-1\/items\/PARENT-FOLDER-ID:\/(.+):\/createUploadSession$/;

interface Scenario {
  taken?: Set<string>;
  /** Names whose commit (final chunk) returns 409. */
  takenAtCommit?: Set<string>;
  sourceAfter?: Record<string, unknown> | "error";
}

function sessionName(call: RecordedCall): string | undefined {
  const match = SESSION_RE.exec(call.url);
  return match?.[1] === undefined ? undefined : decodeURIComponent(match[1]);
}

function scenario({ taken = new Set(), takenAtCommit = new Set(), sourceAfter }: Scenario = {}) {
  let currentName = "";
  return fakeGraph((call) => {
    if (call.method === "POST") {
      const name = sessionName(call);
      if (!name) return graphErrorResponse(400, "unexpected");
      if (taken.has(name)) return graphErrorResponse(409, "nameAlreadyExists");
      currentName = name;
      return jsonResponse({ uploadUrl: UPLOAD_URL, nextExpectedRanges: ["0-"] });
    }
    if (call.method === "PUT" && call.url === UPLOAD_URL) {
      const range = /bytes (\d+)-(\d+)\/(\d+)/.exec(call.headers.get("Content-Range") ?? "");
      if (!range) return graphErrorResponse(400, "badRange");
      const [, , end, total] = range.map(Number) as [number, number, number, number];
      if (end + 1 < total) return jsonResponse({ nextExpectedRanges: [`${end + 1}-`] }, 202);
      if (takenAtCommit.has(currentName)) return graphErrorResponse(409, "nameAlreadyExists");
      return jsonResponse({ id: "NEW-ID", name: currentName, size: total, webUrl: `https://tenant/${currentName}` }, 201);
    }
    if (call.method === "DELETE" && call.url === UPLOAD_URL) return new Response(null, { status: 204 });
    if (call.method === "GET" && call.url.includes("/items/SOURCE-ITEM-ID")) {
      if (sourceAfter === "error") return graphErrorResponse(404, "itemNotFound");
      return jsonResponse({
        id: SOURCE.id,
        eTag: SOURCE.eTag,
        size: SOURCE.size,
        lastModifiedDateTime: SOURCE.lastModifiedDateTime,
        ...sourceAfter,
      });
    }
    return graphErrorResponse(500, `unexpected ${call.method} ${call.url}`);
  });
}

function expectNoWriteToSource(calls: RecordedCall[]) {
  const writes = calls.filter((c) => c.method !== "GET");
  expect(writes.length).toBeGreaterThan(0);
  for (const call of writes) {
    expect(["POST", "PUT", "PATCH", "DELETE"]).toContain(call.method);
    expect(call.url).not.toContain(SOURCE.id);
    expect(call.url).not.toContain(encodeURIComponent(SOURCE.id));
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("uploadSessionPath", () => {
  it("targets the source's parent folder and drive, never the source item", () => {
    const path = uploadSessionPath(SOURCE, "Contract_signed.pdf");
    expect(path).toBe("/drives/drive-1/items/PARENT-FOLDER-ID:/Contract_signed.pdf:/createUploadSession");
    expect(path).not.toContain(SOURCE.id);
  });

  it("URL-encodes unicode and reserved characters in the new name", () => {
    expect(uploadSessionPath(SOURCE, "契約 #1%_signed.pdf")).toBe(
      `/drives/drive-1/items/PARENT-FOLDER-ID:/${encodeURIComponent("契約 #1%_signed.pdf")}:/createUploadSession`,
    );
  });
});

describe("saveSignedCopy", () => {
  it("creates {base}_signed.pdf in the parent folder with conflictBehavior fail", async () => {
    const graph = scenario();
    const result = await saveSignedCopy(graph.client, SOURCE, pdfBuffer(1000));
    expect(result.item).toEqual({ id: "NEW-ID", name: "Contract_signed.pdf", webUrl: "https://tenant/Contract_signed.pdf", size: 1000 });
    expect(result.attempts).toBe(1);
    expect(result.integrity).toEqual({ unchanged: true, changes: [] });

    const post = graph.calls.find((c) => c.method === "POST");
    expect(post?.url).toBe(`${GRAPH_BASE_URL}/drives/drive-1/items/PARENT-FOLDER-ID:/Contract_signed.pdf:/createUploadSession`);
    expect(JSON.parse(String(post?.body))).toEqual({ item: { "@microsoft.graph.conflictBehavior": "fail" } });
    expect(post?.headers.get("Authorization")).toBe("Bearer token-1");
    expectNoWriteToSource(graph.calls);
  });

  it("walks _signed, _signed-2, _signed-3 on 409 without checking names first", async () => {
    const graph = scenario({ taken: new Set(["Contract_signed.pdf", "Contract_signed-2.pdf"]) });
    const result = await saveSignedCopy(graph.client, SOURCE, pdfBuffer());
    expect(result.item.name).toBe("Contract_signed-3.pdf");
    expect(result.attempts).toBe(3);
    expect(graph.calls.filter((c) => c.method === "POST").map(sessionName)).toEqual([
      "Contract_signed.pdf",
      "Contract_signed-2.pdf",
      "Contract_signed-3.pdf",
    ]);
    // Only the post-upload integrity read touches the source; no existence probes.
    expect(graph.calls.filter((c) => c.method === "GET")).toHaveLength(1);
    expectNoWriteToSource(graph.calls);
  });

  it("stops with an error after _signed-50", async () => {
    const taken = new Set<string>(["Contract_signed.pdf"]);
    for (let n = 2; n <= MAX_NAME_ATTEMPTS; n++) taken.add(`Contract_signed-${n}.pdf`);
    const graph = scenario({ taken });
    await expect(saveSignedCopy(graph.client, SOURCE, pdfBuffer())).rejects.toBeInstanceOf(SaveNameExhaustedError);
    const posts = graph.calls.filter((c) => c.method === "POST");
    expect(posts).toHaveLength(50);
    expect(sessionName(posts[49] as RecordedCall)).toBe("Contract_signed-50.pdf");
    expect(graph.calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("moves to the next name when the commit itself reports 409", async () => {
    const graph = scenario({ takenAtCommit: new Set(["Contract_signed.pdf"]) });
    const result = await saveSignedCopy(graph.client, SOURCE, pdfBuffer());
    expect(result.item.name).toBe("Contract_signed-2.pdf");
    expect(graph.calls.some((c) => c.method === "DELETE" && c.url === UPLOAD_URL)).toBe(true);
    expectNoWriteToSource(graph.calls);
  });

  it("uploads 5 MiB chunks (multiples of 320 KiB) to the upload URL without Authorization", async () => {
    expect(UPLOAD_CHUNK_BYTES % (320 * 1024)).toBe(0);
    const total = 2 * UPLOAD_CHUNK_BYTES + 777;
    const graph = scenario();
    const progress: number[] = [];
    await saveSignedCopy(graph.client, SOURCE, pdfBuffer(total), { onProgress: (sent) => progress.push(sent) });
    const puts = graph.calls.filter((c) => c.method === "PUT");
    expect(puts.map((c) => c.headers.get("Content-Range"))).toEqual([
      `bytes 0-${UPLOAD_CHUNK_BYTES - 1}/${total}`,
      `bytes ${UPLOAD_CHUNK_BYTES}-${2 * UPLOAD_CHUNK_BYTES - 1}/${total}`,
      `bytes ${2 * UPLOAD_CHUNK_BYTES}-${total - 1}/${total}`,
    ]);
    expect(puts.map((c) => (c.body as Uint8Array).byteLength)).toEqual([UPLOAD_CHUNK_BYTES, UPLOAD_CHUNK_BYTES, 777]);
    for (const put of puts) {
      expect(put.url).toBe(UPLOAD_URL);
      expect(put.headers.has("Authorization")).toBe(false);
    }
    expect(progress).toEqual([UPLOAD_CHUNK_BYTES, 2 * UPLOAD_CHUNK_BYTES, total]);
  });

  it.each([
    ["not a PDF", bufferFrom("<html></html>"), "not-pdf"],
    ["too big", pdfBuffer(MAX_PDF_BYTES + 1), "too-large"],
    ["empty", new ArrayBuffer(0), "empty"],
  ])("rejects a payload that is %s before any network call", async (_label, bytes, reason) => {
    const graph = scenario();
    const error = await saveSignedCopy(graph.client, SOURCE, bytes).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PdfValidationError);
    expect((error as PdfValidationError).reason).toBe(reason);
    expect(graph.calls).toHaveLength(0);
  });

  it("stops with a clear error instead of sending a name over 255 characters", async () => {
    const longSource: SourceSnapshot = { ...SOURCE, name: `${"x".repeat(244)}.pdf` };
    const graph = scenario({ taken: new Set([`${"x".repeat(244)}_signed.pdf`]) });
    const error = await saveSignedCopy(graph.client, longSource, pdfBuffer()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SaveNameTooLongError);
    expect((error as SaveNameTooLongError).fileName).toHaveLength(257);
    expect((error as Error).message).toMatch(/255-character limit/);
    expect(graph.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("discards the upload session when a chunk fails on the network", async () => {
    const graph = fakeGraph((call) => {
      if (call.method === "POST") return jsonResponse({ uploadUrl: UPLOAD_URL });
      if (call.method === "PUT") throw new TypeError("Failed to fetch");
      return new Response(null, { status: 204 });
    });
    const error = await saveSignedCopy(graph.client, SOURCE, pdfBuffer()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GraphError);
    expect((error as GraphError).status).toBe(0);
    expect(graph.calls.map((c) => c.method)).toEqual(["POST", "PUT", "DELETE"]);
    expect(graph.calls[2]?.url).toBe(UPLOAD_URL);
    expect(graph.calls[2]?.headers.has("Authorization")).toBe(false);
  });

  it("reports and logs a source whose metadata changed", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const graph = scenario({ sourceAfter: { eTag: '"{ABC},4"', lastModifiedDateTime: "2026-12-07T09:00:00Z" } });
    const result = await saveSignedCopy(graph.client, SOURCE, pdfBuffer());
    expect(result.integrity.unchanged).toBe(false);
    expect(result.integrity.changes).toEqual([
      { field: "eTag", before: '"{ABC},3"', after: '"{ABC},4"' },
      { field: "lastModifiedDateTime", before: "2026-11-30T12:00:00Z", after: "2026-12-07T09:00:00Z" },
    ]);
    expect(consoleError).toHaveBeenCalledOnce();
    expectNoWriteToSource(graph.calls);
  });

  it("reports the integrity as unverified when the source cannot be re-read", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const graph = scenario({ sourceAfter: "error" });
    const result = await saveSignedCopy(graph.client, SOURCE, pdfBuffer());
    expect(result.item.name).toBe("Contract_signed.pdf");
    expect(result.integrity.unchanged).toBe(false);
    expect(result.integrity.error).toMatch(/404/);
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it("handles a source already named *_signed.pdf without ever writing to it", async () => {
    const tricky: SourceSnapshot = { ...SOURCE, name: "Contract_signed.pdf" };
    const graph = scenario({ taken: new Set(["Contract_signed_signed.pdf"]) });
    const result = await saveSignedCopy(graph.client, tricky, pdfBuffer());
    expect(result.item.name).toBe("Contract_signed_signed-2.pdf");
    expect(result.item.name).not.toBe(tricky.name);
    expectNoWriteToSource(graph.calls);
  });
});
