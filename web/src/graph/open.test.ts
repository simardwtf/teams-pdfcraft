// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_PDF_BYTES, PdfValidationError } from "../pdf-safety";
import { GRAPH_BASE_URL } from "./client";
import { SourceChangedWhileOpeningError, openSourcePdf, readBodyCapped } from "./open";
import { type FakeHandler, bufferFrom, fakeGraph, jsonResponse, pdfBuffer } from "./testing";

const DOWNLOAD = "https://tenant.sharepoint.com/_layouts/15/download.aspx?UniqueId=x&tempauth=y";
const META = {
  id: "item-1",
  name: "Contract.pdf",
  size: 64,
  file: { mimeType: "application/pdf" },
  eTag: '"{ABC},3"',
  lastModifiedDateTime: "2026-11-30T12:00:00Z",
  webUrl: "https://tenant/Contract.pdf",
  parentReference: { driveId: "drive-1", id: "parent-1" },
  "@microsoft.graph.downloadUrl": DOWNLOAD,
};

/** Serves META for metadata reads (optionally a different state on the re-check) and `content` at the download URL. */
function source(content: ArrayBuffer, recheck: Record<string, unknown> = {}): FakeHandler {
  let metadataReads = 0;
  return (call) => {
    if (call.url === DOWNLOAD) return new Response(content);
    return jsonResponse(++metadataReads === 1 ? META : { ...META, ...recheck });
  };
}

async function rejectionReason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(PdfValidationError);
    return (error as PdfValidationError).reason;
  }
  throw new Error("expected a rejection");
}

describe("openSourcePdf", () => {
  it("records the metadata, downloads via downloadUrl without Authorization, then re-checks the metadata", async () => {
    const graph = fakeGraph(source(pdfBuffer(64)));
    const opened = await openSourcePdf(graph.client, "drive-1", "item-1");
    expect(opened.source).toEqual({
      driveId: "drive-1",
      id: "item-1",
      parentId: "parent-1",
      name: "Contract.pdf",
      eTag: '"{ABC},3"',
      size: 64,
      lastModifiedDateTime: "2026-11-30T12:00:00Z",
      webUrl: "https://tenant/Contract.pdf",
    });
    expect(opened.bytes.byteLength).toBe(64);
    expect(graph.calls.map((c) => `${c.method} ${c.url.split("?")[0]}`)).toEqual([
      `GET ${GRAPH_BASE_URL}/drives/drive-1/items/item-1`,
      `GET ${DOWNLOAD.split("?")[0]}`,
      `GET ${GRAPH_BASE_URL}/drives/drive-1/items/item-1`,
    ]);
    expect(new URL(graph.calls[0]?.url ?? "").searchParams.get("$select")).toContain("@microsoft.graph.downloadUrl");
    expect(graph.calls[0]?.headers.get("Authorization")).toBe("Bearer token-1");
    expect(graph.calls[1]?.headers.has("Authorization")).toBe(false);
  });

  it("refuses bytes when the file changed between the metadata read and the download", async () => {
    const graph = fakeGraph(source(pdfBuffer(64), { eTag: '"{ABC},4"' }));
    const error = await openSourcePdf(graph.client, "drive-1", "item-1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SourceChangedWhileOpeningError);
    expect((error as SourceChangedWhileOpeningError).changes).toEqual([
      { field: "eTag", before: '"{ABC},3"', after: '"{ABC},4"' },
    ]);
  });

  it("rejects files over 100 MiB from metadata without downloading", async () => {
    const graph = fakeGraph(() => jsonResponse({ ...META, size: MAX_PDF_BYTES + 1 }));
    expect(await rejectionReason(openSourcePdf(graph.client, "drive-1", "item-1"))).toBe("too-large");
    expect(graph.calls).toHaveLength(1);
  });

  it("rejects content that does not start with %PDF-", async () => {
    const graph = fakeGraph(source(bufferFrom("<!DOCTYPE html>")));
    expect(await rejectionReason(openSourcePdf(graph.client, "drive-1", "item-1"))).toBe("not-pdf");
  });

  it("rejects folders", async () => {
    const graph = fakeGraph(() => jsonResponse({ ...META, file: undefined, folder: {} }));
    await expect(openSourcePdf(graph.client, "drive-1", "item-1")).rejects.toThrow(/not a file/);
  });
});

describe("readBodyCapped", () => {
  function streamOf(chunks: number[]): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start(controller) {
        for (const size of chunks) controller.enqueue(new Uint8Array(size).fill(1));
        controller.close();
      },
    });
  }

  it("joins streamed chunks", async () => {
    const buffer = await readBodyCapped(new Response(streamOf([3, 4, 5])), 100);
    expect(buffer.byteLength).toBe(12);
  });

  it("stops a stream that grows past the cap", async () => {
    expect(await rejectionReason(readBodyCapped(new Response(streamOf([60, 60])), 100))).toBe("too-large");
  });

  it("rejects a declared Content-Length over the cap", async () => {
    const response = new Response(streamOf([10]), { headers: { "Content-Length": "101" } });
    expect(await rejectionReason(readBodyCapped(response, 100))).toBe("too-large");
  });
});
