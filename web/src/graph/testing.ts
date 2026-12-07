// Test helpers for the graph module (imported only by *.test.ts).
import { createGraphClient, type GraphClient } from "./client";

export interface RecordedCall {
  method: string;
  url: string;
  headers: Headers;
  body: unknown;
}

export type FakeHandler = (call: RecordedCall) => Response | Promise<Response>;

export interface FakeGraph {
  client: GraphClient;
  calls: RecordedCall[];
  sleeps: number[];
  tokenRequests: boolean[];
}

export function fakeGraph(handler: FakeHandler, tokens: string[] = ["token-1", "token-2", "token-3"]): FakeGraph {
  const calls: RecordedCall[] = [];
  const sleeps: number[] = [];
  const tokenRequests: boolean[] = [];
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const call: RecordedCall = {
      method: (init.method ?? "GET").toUpperCase(),
      url: String(input),
      headers: new Headers(init.headers),
      body: init.body,
    };
    calls.push(call);
    return handler(call);
  };
  const client = createGraphClient({
    fetch: fetch as typeof globalThis.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    getToken: async ({ forceRefresh }) => {
      tokenRequests.push(forceRefresh);
      return tokens[Math.min(tokenRequests.length - 1, tokens.length - 1)] ?? "token";
    },
  });
  return { client, calls, sleeps, tokenRequests };
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

export function graphErrorResponse(status: number, code = "error", headers: Record<string, string> = {}): Response {
  return jsonResponse({ error: { code, message: `${code} message` } }, status, headers);
}

/** An ArrayBuffer of `size` bytes starting with "%PDF-". */
export function pdfBuffer(size = 64): ArrayBuffer {
  const bytes = new Uint8Array(size);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  return bytes.buffer;
}

export function bufferFrom(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}
