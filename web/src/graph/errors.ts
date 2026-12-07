export type GraphErrorKind =
  | "unauthorized"
  | "forbidden"
  | "not-found"
  | "conflict"
  | "throttled"
  | "http"
  | "network";

export class GraphError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly kind: GraphErrorKind;
  readonly retryAfterMs: number | undefined;

  constructor(status: number, code: string | undefined, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "GraphError";
    this.status = status;
    this.code = code;
    this.kind = kindForStatus(status);
    this.retryAfterMs = retryAfterMs;
  }
}

function kindForStatus(status: number): GraphErrorKind {
  switch (status) {
    case 0:
      return "network";
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not-found";
    case 409:
      return "conflict";
    case 429:
    case 503:
      return "throttled";
    default:
      return "http";
  }
}

/** Builds a GraphError from a failed response, reading the Graph error body if present. */
export async function graphErrorFromResponse(response: Response): Promise<GraphError> {
  let code: string | undefined;
  let message = response.statusText || `HTTP ${response.status}`;
  try {
    const body = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof body?.error?.code === "string") code = body.error.code;
    if (typeof body?.error?.message === "string" && body.error.message) message = body.error.message;
  } catch {
    // Non-JSON error body: keep the status text.
  }
  return new GraphError(response.status, code, message, parseRetryAfter(response.headers.get("Retry-After")));
}

/** Retry-After as delta-seconds or an HTTP date, in milliseconds. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - now);
}

/** A user-facing sentence for any error thrown by the graph module. */
export function describeGraphError(error: unknown): string {
  if (error instanceof GraphError) {
    switch (error.kind) {
      case "forbidden":
        return "You have no access to this file or folder. (HTTP 403)";
      case "not-found":
        return "The file or folder was not found. It may have been moved or deleted. (HTTP 404)";
      case "unauthorized":
        return "Sign-in expired or consent is missing. Sign in again. (HTTP 401)";
      case "conflict":
        return "A file with that name already exists. (HTTP 409)";
      case "throttled":
        return error.retryAfterMs !== undefined
          ? `Microsoft Graph is busy. Try again in ${Math.ceil(error.retryAfterMs / 1000)} seconds. (HTTP ${error.status})`
          : `Microsoft Graph is busy. Try again in a moment. (HTTP ${error.status})`;
      case "network":
        return "Could not reach Microsoft Graph. Check your connection.";
      default:
        return `Microsoft Graph error (HTTP ${error.status})${error.message ? `: ${error.message}` : ""}`;
    }
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
