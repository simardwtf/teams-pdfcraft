/**
 * Shell side of PdfCraft's built-in `?host=parent` host contract (craft-web-host v1).
 * PdfCraft runs in a same-origin iframe; messages are `{ type: "pdfcraft:<kind>", ...fields }`
 * sent with postMessage to the page's own origin. No custom bridge: this only speaks
 * the upstream contract, and the engine's own save message is the only save path.
 */
import { checkPdfBytes, isValidFileName, parsePdfPayload, type PdfRejectReason } from "../pdf-safety";

const PREFIX = "pdfcraft:";

/** Save ids are opaque to the host; it echoes them back in `saved`. */
export type SaveId = string | number;

export type EngineMessage =
  | { kind: "ready"; appVersion?: string }
  | { kind: "save"; name: string; bytes: ArrayBuffer; id?: SaveId; saveAs: boolean }
  /** A save from the engine whose payload failed validation (not a PDF, too large, bad name). */
  | { kind: "invalid-save"; reason: PdfRejectReason | "bad-name"; id?: SaveId }
  | { kind: "dirty"; dirty: boolean }
  | { kind: "failed"; error: string; id?: SaveId };

export interface ExpectedPeer {
  origin: string;
  /** The engine iframe's contentWindow; null while it is not attached. */
  source: MessageEventSource | null;
}

type MessageLike = Pick<MessageEvent, "origin" | "source" | "data">;

/**
 * Returns the parsed message only when it comes from the expected origin AND the
 * expected window; everything else (other origins, other windows, unknown types,
 * malformed fields) yields null and is ignored silently.
 */
export function acceptEngineMessage(event: MessageLike, expected: ExpectedPeer): EngineMessage | null {
  if (event.origin !== expected.origin) return null;
  if (expected.source === null || event.source !== expected.source) return null;
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null || !("type" in data)) return null;
  const { type } = data;
  if (typeof type !== "string" || !type.startsWith(PREFIX)) return null;
  const id = "id" in data ? saveId(data.id) : undefined;

  switch (type.slice(PREFIX.length)) {
    case "ready": {
      const appVersion = "appVersion" in data && typeof data.appVersion === "string" ? data.appVersion : undefined;
      return { kind: "ready", appVersion };
    }
    case "save": {
      const payload = parsePdfPayload(data, type);
      const saveAs = "saveAs" in data && data.saveAs === true;
      if (payload) return { kind: "save", name: payload.name, bytes: payload.bytes, id, saveAs };
      const name = "name" in data ? data.name : undefined;
      const bytes = "bytes" in data ? data.bytes : undefined;
      const reason = isValidFileName(name) ? (checkPdfBytes(bytes instanceof ArrayBuffer ? bytes : null) ?? "not-arraybuffer") : "bad-name";
      return { kind: "invalid-save", reason, id };
    }
    case "dirty":
      return "dirty" in data && typeof data.dirty === "boolean" ? { kind: "dirty", dirty: data.dirty } : null;
    case "failed":
      return "error" in data && typeof data.error === "string" ? { kind: "failed", error: data.error.slice(0, 500), id } : null;
    default:
      return null;
  }
}

function saveId(value: unknown): SaveId | undefined {
  if (typeof value === "string" && value.length > 0 && value.length <= 256) return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return undefined;
}

/**
 * Listens on `host` (the shell window) for messages from `iframe`'s window on
 * `origin`. Returns the unsubscribe function.
 */
export function listenToEngine(
  host: Window,
  iframe: HTMLIFrameElement,
  origin: string,
  onMessage: (message: EngineMessage) => void,
): () => void {
  const listener = (event: MessageEvent): void => {
    const message = acceptEngineMessage(event, { origin, source: iframe.contentWindow });
    if (message) onMessage(message);
  };
  host.addEventListener("message", listener);
  return () => host.removeEventListener("message", listener);
}

/** Hands the document to the engine. The buffer is transferred: `bytes` is detached afterwards. */
export function postOpen(iframe: HTMLIFrameElement, origin: string, name: string, bytes: ArrayBuffer): void {
  const target = iframe.contentWindow;
  if (!target) throw new Error("PdfCraft is not loaded.");
  target.postMessage({ type: `${PREFIX}open`, name, bytes }, origin, [bytes]);
}

/** Tells the engine the save with `id` is stored, so it clears its unsaved flag. */
export function postSaved(iframe: HTMLIFrameElement, origin: string, id: SaveId): void {
  iframe.contentWindow?.postMessage({ type: `${PREFIX}saved`, id }, origin);
}
