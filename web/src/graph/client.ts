import { GraphError, graphErrorFromResponse, parseRetryAfter } from "./errors";

export const GRAPH_BASE_URL = "https://graph.microsoft.com/v1.0";
/** Retries for 429/503 responses (on top of the first attempt). */
export const MAX_THROTTLE_RETRIES = 3;
const DEFAULT_BACKOFF_MS = 1000;
/** A Retry-After longer than this is not waited out: the response is returned and becomes a GraphError carrying retryAfterMs. */
export const MAX_RETRY_WAIT_MS = 120_000;

export interface TokenRequest {
  /** True after Graph answered 401: the caller must bypass its token cache. */
  forceRefresh: boolean;
}

/** Supplies a delegated Graph access token. Tokens are never logged or stored here. */
export type GetToken = (request: TokenRequest) => Promise<string>;

export interface GraphClientOptions {
  getToken: GetToken;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  baseUrl?: string;
}

export interface GraphRequestInit {
  /** Serialized as JSON with Content-Type application/json. */
  json?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface GraphClient {
  readonly baseUrl: string;
  /**
   * Authenticated Graph request. `pathOrUrl` is a path relative to the Graph
   * base URL ("/me/drive/recent") or an absolute Graph URL such as an
   * @odata.nextLink. Throws GraphError for any non-2xx final response.
   */
  request(method: string, pathOrUrl: string, init?: GraphRequestInit): Promise<Response>;
  getJson<T>(pathOrUrl: string): Promise<T>;
  postJson<T>(pathOrUrl: string, body: unknown): Promise<T>;
  /**
   * Request to a pre-authenticated URL (upload session). Never carries an
   * Authorization header. Retries 429/503 like Graph calls; returns the final
   * response whatever its status so the caller can interpret upload codes.
   */
  sendUnauthenticated(url: string, init: RequestInit): Promise<Response>;
}

function defaultSleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

export function createGraphClient(options: GraphClientOptions): GraphClient {
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const sleep = options.sleep ?? defaultSleep;
  const baseUrl = (options.baseUrl ?? GRAPH_BASE_URL).replace(/\/+$/, "");
  const graphOrigin = new URL(baseUrl).origin;

  function resolve(pathOrUrl: string): string {
    if (pathOrUrl.startsWith("/")) return baseUrl + pathOrUrl;
    let url: URL;
    try {
      url = new URL(pathOrUrl);
    } catch {
      throw new Error(`Invalid Graph path: ${pathOrUrl}`);
    }
    // Only ever attach the bearer token to the Graph origin.
    if (url.origin !== graphOrigin) throw new Error(`Refusing to send a Graph token to ${url.origin}`);
    return url.href;
  }

  async function send(url: string, init: RequestInit, authenticated: boolean): Promise<Response> {
    let token = authenticated ? await options.getToken({ forceRefresh: false }) : undefined;
    let refreshed = false;
    let retries = 0;
    for (;;) {
      const headers = new Headers(init.headers);
      if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
      else headers.delete("Authorization");

      let response: Response;
      try {
        response = await fetchImpl(url, { ...init, headers });
      } catch (error) {
        if (init.signal?.aborted) throw error;
        throw new GraphError(0, undefined, error instanceof Error ? error.message : String(error));
      }

      if (response.status === 401 && authenticated && !refreshed) {
        refreshed = true;
        token = await options.getToken({ forceRefresh: true });
        continue;
      }
      if ((response.status === 429 || response.status === 503) && retries < MAX_THROTTLE_RETRIES) {
        const hinted = parseRetryAfter(response.headers.get("Retry-After"));
        // Never retry before the server's delay; give up instead of waiting minutes.
        if (hinted !== undefined && hinted > MAX_RETRY_WAIT_MS) return response;
        retries++;
        await sleep(hinted ?? DEFAULT_BACKOFF_MS * 2 ** (retries - 1));
        continue;
      }
      return response;
    }
  }

  async function request(method: string, pathOrUrl: string, init: GraphRequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = { ...init.headers };
    let body: string | undefined;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      headers["Content-Type"] = "application/json";
    }
    const response = await send(resolve(pathOrUrl), { method, headers, body, signal: init.signal }, true);
    if (!response.ok) throw await graphErrorFromResponse(response);
    return response;
  }

  return {
    baseUrl,
    request,
    async getJson<T>(pathOrUrl: string): Promise<T> {
      const response = await request("GET", pathOrUrl);
      return (await response.json()) as T;
    },
    async postJson<T>(pathOrUrl: string, json: unknown): Promise<T> {
      const response = await request("POST", pathOrUrl, { json });
      return (await response.json()) as T;
    },
    sendUnauthenticated(url: string, init: RequestInit): Promise<Response> {
      if (new URL(url).protocol !== "https:") throw new Error("Upload URL must use https");
      return send(url, init, false);
    },
  };
}
