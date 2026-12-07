// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GRAPH_BASE_URL, MAX_RETRY_WAIT_MS, MAX_THROTTLE_RETRIES } from "./client";
import { GraphError, describeGraphError, parseRetryAfter } from "./errors";
import { fakeGraph, graphErrorResponse, jsonResponse } from "./testing";

async function rejection(promise: Promise<unknown>): Promise<GraphError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GraphError);
    return error as GraphError;
  }
  throw new Error("expected a rejection");
}

describe("createGraphClient", () => {
  it("sends the bearer token to Graph paths", async () => {
    const graph = fakeGraph(() => jsonResponse({ id: "me" }));
    await expect(graph.client.getJson("/me")).resolves.toEqual({ id: "me" });
    expect(graph.calls[0]?.url).toBe(`${GRAPH_BASE_URL}/me`);
    expect(graph.calls[0]?.headers.get("Authorization")).toBe("Bearer token-1");
    expect(graph.tokenRequests).toEqual([false]);
  });

  it("gets a fresh token once on 401 and retries", async () => {
    const graph = fakeGraph((call) =>
      call.headers.get("Authorization") === "Bearer token-1" ? graphErrorResponse(401) : jsonResponse({ ok: true }),
    );
    await expect(graph.client.getJson("/me")).resolves.toEqual({ ok: true });
    expect(graph.tokenRequests).toEqual([false, true]);
    expect(graph.calls.map((c) => c.headers.get("Authorization"))).toEqual(["Bearer token-1", "Bearer token-2"]);
  });

  it("stops after the second 401", async () => {
    const graph = fakeGraph(() => graphErrorResponse(401, "InvalidAuthenticationToken"));
    const error = await rejection(graph.client.getJson("/me"));
    expect(error.status).toBe(401);
    expect(error.kind).toBe("unauthorized");
    expect(error.code).toBe("InvalidAuthenticationToken");
    expect(graph.calls).toHaveLength(2);
    expect(graph.tokenRequests).toEqual([false, true]);
  });

  it("honors Retry-After on 429 and 503", async () => {
    let n = 0;
    const graph = fakeGraph(() => {
      n++;
      if (n === 1) return graphErrorResponse(429, "tooManyRequests", { "Retry-After": "7" });
      if (n === 2) return graphErrorResponse(503, "serviceNotAvailable", { "Retry-After": "2" });
      return jsonResponse({ ok: true });
    });
    await expect(graph.client.getJson("/me")).resolves.toEqual({ ok: true });
    expect(graph.sleeps).toEqual([7000, 2000]);
  });

  it("retries throttling at most 3 times, then reports the status", async () => {
    const graph = fakeGraph(() => graphErrorResponse(503, "serviceNotAvailable", { "Retry-After": "1" }));
    const error = await rejection(graph.client.getJson("/me"));
    expect(error.status).toBe(503);
    expect(error.kind).toBe("throttled");
    expect(error.retryAfterMs).toBe(1000);
    expect(graph.calls).toHaveLength(MAX_THROTTLE_RETRIES + 1);
    expect(graph.sleeps).toEqual([1000, 1000, 1000]);
  });

  it("backs off without Retry-After", async () => {
    let n = 0;
    const graph = fakeGraph(() => (++n < 3 ? graphErrorResponse(429) : jsonResponse({})));
    await graph.client.getJson("/me");
    expect(graph.sleeps).toEqual([1000, 2000]);
  });

  it("waits the full Retry-After up to the cap", async () => {
    let n = 0;
    const graph = fakeGraph(() => (++n === 1 ? graphErrorResponse(429, "t", { "Retry-After": "120" }) : jsonResponse({})));
    await graph.client.getJson("/me");
    expect(graph.sleeps).toEqual([MAX_RETRY_WAIT_MS]);
  });

  it("does not retry early when Retry-After exceeds the cap; the error carries the delay", async () => {
    const graph = fakeGraph(() => graphErrorResponse(429, "tooManyRequests", { "Retry-After": "300" }));
    const error = await rejection(graph.client.getJson("/me"));
    expect(error.status).toBe(429);
    expect(error.retryAfterMs).toBe(300_000);
    expect(graph.sleeps).toEqual([]);
    expect(graph.calls).toHaveLength(1);
    expect(describeGraphError(error)).toMatch(/300 seconds/);
  });

  it.each([
    [403, "forbidden", /no access to this file or folder/i],
    [404, "not-found", /not found/i],
    [409, "conflict", /already exists/i],
    [500, "http", /HTTP 500/],
  ] as const)("maps %i to %s without retrying", async (status, kind, text) => {
    const graph = fakeGraph(() => graphErrorResponse(status));
    const error = await rejection(graph.client.getJson("/x"));
    expect(error.status).toBe(status);
    expect(error.kind).toBe(kind);
    expect(describeGraphError(error)).toMatch(text);
    expect(graph.calls).toHaveLength(1);
  });

  it("reports network failures as status 0", async () => {
    const graph = fakeGraph(() => {
      throw new TypeError("Failed to fetch");
    });
    const error = await rejection(graph.client.getJson("/me"));
    expect(error.status).toBe(0);
    expect(error.kind).toBe("network");
  });

  it("follows absolute Graph URLs but never sends the token elsewhere", async () => {
    const graph = fakeGraph(() => jsonResponse({}));
    await graph.client.getJson(`${GRAPH_BASE_URL}/drives/d/items/f/children?$skiptoken=abc`);
    expect(graph.calls[0]?.headers.get("Authorization")).toBe("Bearer token-1");
    await expect(graph.client.getJson("https://evil.example.com/v1.0/me")).rejects.toThrow(/Refusing/);
    expect(graph.calls).toHaveLength(1);
  });

  it("sendUnauthenticated never carries Authorization and requires https", async () => {
    const graph = fakeGraph(() => new Response(null, { status: 202 }));
    const response = await graph.client.sendUnauthenticated("https://tenant.sharepoint.com/upload?x=1", {
      method: "PUT",
      headers: { Authorization: "Bearer leaked", "Content-Range": "bytes 0-0/1" },
      body: new Uint8Array([1]),
    });
    expect(response.status).toBe(202);
    expect(graph.calls[0]?.headers.has("Authorization")).toBe(false);
    expect(graph.tokenRequests).toEqual([]);
    expect(() => graph.client.sendUnauthenticated("http://tenant.sharepoint.com/upload", { method: "PUT" })).toThrow(
      /https/,
    );
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds and HTTP dates", () => {
    expect(parseRetryAfter("5")).toBe(5000);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter("soon")).toBeUndefined();
    const now = Date.parse("2026-12-07T10:00:00Z");
    expect(parseRetryAfter("Mon, 07 Dec 2026 10:00:30 GMT", now)).toBe(30_000);
    expect(parseRetryAfter("Mon, 07 Dec 2026 09:00:00 GMT", now)).toBe(0);
  });
});
