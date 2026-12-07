import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PDF_BYTES } from "../pdf-safety";
import { acceptEngineMessage, listenToEngine, postOpen, type EngineMessage } from "./bridge";

function pdfBuffer(extra = 16): ArrayBuffer {
  const bytes = new Uint8Array(5 + extra);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
  return bytes.buffer;
}

function saveData(bytes: ArrayBuffer = pdfBuffer(), name: unknown = "doc.pdf"): Record<string, unknown> {
  return { type: "pdfcraft:save", name, bytes, id: 7, saveAs: false };
}

describe("engine messages in the shell window", () => {
  let iframe: HTMLIFrameElement;
  let other: HTMLIFrameElement;
  let received: EngineMessage[];
  let stop: () => void;

  beforeEach(() => {
    iframe = document.createElement("iframe");
    other = document.createElement("iframe");
    document.body.append(iframe, other);
    received = [];
    stop = listenToEngine(window, iframe, location.origin, (m) => received.push(m));
  });

  afterEach(() => {
    stop();
    iframe.remove();
    other.remove();
  });

  function dispatch(data: unknown, origin: string, source: Window | null): void {
    window.dispatchEvent(new MessageEvent("message", { data, origin, source }));
  }

  it("accepts a save from the engine window on the same origin", () => {
    dispatch(saveData(), location.origin, iframe.contentWindow);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ kind: "save", name: "doc.pdf", id: 7, saveAs: false });
  });

  it("ignores a message from another origin, even from the engine window", () => {
    dispatch(saveData(), "https://evil.example", iframe.contentWindow);
    dispatch({ type: "pdfcraft:ready" }, "https://teams.microsoft.com", iframe.contentWindow);
    expect(received).toEqual([]);
  });

  it("ignores a same-origin message from a different window", () => {
    dispatch(saveData(), location.origin, other.contentWindow);
    dispatch(saveData(), location.origin, window);
    dispatch(saveData(), location.origin, null);
    expect(received).toEqual([]);
  });
});

describe("acceptEngineMessage payload validation", () => {
  const source = {} as MessageEventSource; // identity is all that is compared
  const expected = { origin: "https://pdf.example", source };
  const accept = (data: unknown) => acceptEngineMessage({ data, origin: expected.origin, source }, expected);

  it("rejects a save whose bytes are not a PDF", () => {
    const bytes = Uint8Array.from("<html>not a pdf</html>", (c) => c.charCodeAt(0)).buffer;
    expect(accept(saveData(bytes))).toEqual({ kind: "invalid-save", reason: "not-pdf", id: 7 });
  });

  it("rejects a save over 100 MiB", () => {
    const big = new Uint8Array(MAX_PDF_BYTES + 1);
    big.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    expect(accept(saveData(big.buffer))).toEqual({ kind: "invalid-save", reason: "too-large", id: 7 });
  });

  it("rejects empty bytes, non-ArrayBuffer bytes and bad names", () => {
    expect(accept(saveData(new ArrayBuffer(0)))).toMatchObject({ kind: "invalid-save", reason: "empty" });
    expect(accept({ ...saveData(), bytes: new Uint8Array(pdfBuffer()) })).toMatchObject({
      kind: "invalid-save",
      reason: "not-arraybuffer",
    });
    expect(accept(saveData(pdfBuffer(), "x".repeat(256)))).toMatchObject({ kind: "invalid-save", reason: "bad-name" });
    expect(accept(saveData(pdfBuffer(), 42))).toMatchObject({ kind: "invalid-save", reason: "bad-name" });
  });

  it("ignores unknown types and malformed control messages", () => {
    expect(accept({ type: "open", name: "a.pdf", bytes: pdfBuffer() })).toBeNull();
    expect(accept({ type: "pdfcraft:open", name: "a.pdf", bytes: pdfBuffer() })).toBeNull();
    expect(accept({ type: "pdfcraft:dirty", dirty: "yes" })).toBeNull();
    expect(accept("pdfcraft:ready")).toBeNull();
    expect(accept(null)).toBeNull();
  });
});

describe("postOpen", () => {
  it("posts the open message to the engine's origin and transfers the buffer", () => {
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const target = iframe.contentWindow!;
    const spy = vi.spyOn(target, "postMessage").mockImplementation(() => {});
    const bytes = pdfBuffer();
    postOpen(iframe, location.origin, "a.pdf", bytes);
    expect(spy).toHaveBeenCalledWith({ type: "pdfcraft:open", name: "a.pdf", bytes }, location.origin, [bytes]);
    iframe.remove();
  });
});
