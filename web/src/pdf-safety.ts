/** Byte and payload checks shared by the Graph client and the PdfCraft bridge. */

export const MAX_PDF_BYTES = 100 * 1024 * 1024;
export const MAX_FILE_NAME_LENGTH = 255;

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

export type PdfRejectReason = "not-arraybuffer" | "empty" | "not-pdf" | "too-large";

const REJECT_MESSAGES: Record<PdfRejectReason, string> = {
  "not-arraybuffer": "The file data is missing or unreadable.",
  empty: "The file is empty.",
  "not-pdf": "This file is not a PDF (it does not start with %PDF-).",
  "too-large": "This file is larger than 100 MiB and cannot be opened here.",
};

export class PdfValidationError extends Error {
  readonly reason: PdfRejectReason;
  constructor(reason: PdfRejectReason) {
    super(REJECT_MESSAGES[reason]);
    this.name = "PdfValidationError";
    this.reason = reason;
  }
}

/** Returns null when the bytes are an acceptable PDF, otherwise the reason. */
export function checkPdfBytes(bytes: unknown): PdfRejectReason | null {
  let view: Uint8Array;
  if (bytes instanceof ArrayBuffer) view = new Uint8Array(bytes);
  else if (bytes instanceof Uint8Array) view = bytes;
  else return "not-arraybuffer";
  if (view.byteLength === 0) return "empty";
  if (view.byteLength > MAX_PDF_BYTES) return "too-large";
  if (view.byteLength < PDF_MAGIC.length) return "not-pdf";
  for (let i = 0; i < PDF_MAGIC.length; i++) {
    if (view[i] !== PDF_MAGIC[i]) return "not-pdf";
  }
  return null;
}

/** Same rule as checkPdfBytes, reported as "ok" or the rejection reason. */
export function validatePdfBytes(bytes: unknown): "ok" | PdfRejectReason {
  return checkPdfBytes(bytes) ?? "ok";
}

export function assertPdfBytes(bytes: unknown): asserts bytes is ArrayBuffer | Uint8Array {
  const reason = checkPdfBytes(bytes);
  if (reason) throw new PdfValidationError(reason);
}

export function isValidFileName(name: unknown): name is string {
  return typeof name === "string" && name.length > 0 && name.length <= MAX_FILE_NAME_LENGTH;
}

export interface PdfPayload {
  type: string;
  name: string;
  bytes: ArrayBuffer;
}

/**
 * Validates a bridge message body: `{ type, name, bytes }` where bytes is an
 * ArrayBuffer holding a PDF of at most 100 MiB. Returns null for anything else.
 */
export function parsePdfPayload(data: unknown, expectedType: string): PdfPayload | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, name, bytes } = data as Record<string, unknown>;
  if (type !== expectedType) return null;
  if (!isValidFileName(name)) return null;
  if (!(bytes instanceof ArrayBuffer)) return null;
  if (checkPdfBytes(bytes) !== null) return null;
  return { type, name, bytes };
}
