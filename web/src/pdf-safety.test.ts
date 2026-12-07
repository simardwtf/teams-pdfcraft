// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MAX_FILE_NAME_LENGTH,
  MAX_PDF_BYTES,
  PdfValidationError,
  assertPdfBytes,
  checkPdfBytes,
  isValidFileName,
  parsePdfPayload,
  validatePdfBytes,
} from "./pdf-safety";
import { bufferFrom, pdfBuffer } from "./graph/testing";

describe("checkPdfBytes", () => {
  it("accepts data that starts with %PDF-", () => {
    expect(checkPdfBytes(bufferFrom("%PDF-1.7\n%..."))).toBeNull();
    expect(checkPdfBytes(new Uint8Array(pdfBuffer(10)))).toBeNull();
    expect(validatePdfBytes(pdfBuffer())).toBe("ok");
  });

  it("rejects data that is not a PDF", () => {
    expect(checkPdfBytes(bufferFrom("<html>%PDF-"))).toBe("not-pdf");
    expect(checkPdfBytes(bufferFrom("%PDF"))).toBe("not-pdf");
    expect(checkPdfBytes(bufferFrom("%pdf-1.4"))).toBe("not-pdf");
    expect(checkPdfBytes(bufferFrom(" %PDF-1.4"))).toBe("not-pdf");
    expect(checkPdfBytes(new ArrayBuffer(0))).toBe("empty");
    expect(checkPdfBytes("%PDF-1.4")).toBe("not-arraybuffer");
    expect(checkPdfBytes(null)).toBe("not-arraybuffer");
    expect(validatePdfBytes(bufferFrom("PK\u0003\u0004"))).toBe("not-pdf");
  });

  it("accepts exactly 100 MiB and rejects one byte more", () => {
    expect(checkPdfBytes(pdfBuffer(MAX_PDF_BYTES))).toBeNull();
    expect(checkPdfBytes(pdfBuffer(MAX_PDF_BYTES + 1))).toBe("too-large");
  });

  it("assertPdfBytes throws a PdfValidationError carrying the reason", () => {
    expect(() => assertPdfBytes(bufferFrom("hello"))).toThrow(PdfValidationError);
    let caught: unknown;
    try {
      assertPdfBytes(pdfBuffer(MAX_PDF_BYTES + 1));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PdfValidationError);
    expect((caught as PdfValidationError).reason).toBe("too-large");
  });
});

describe("isValidFileName", () => {
  it("allows 1 to 255 character strings only", () => {
    expect(isValidFileName("a.pdf")).toBe(true);
    expect(isValidFileName("x".repeat(MAX_FILE_NAME_LENGTH))).toBe(true);
    expect(isValidFileName("x".repeat(MAX_FILE_NAME_LENGTH + 1))).toBe(false);
    expect(isValidFileName("")).toBe(false);
    expect(isValidFileName(42)).toBe(false);
    expect(isValidFileName(undefined)).toBe(false);
  });
});

describe("parsePdfPayload", () => {
  it("returns the payload for a valid message of the expected type", () => {
    const bytes = pdfBuffer();
    expect(parsePdfPayload({ type: "save", name: "a.pdf", bytes }, "save")).toEqual({ type: "save", name: "a.pdf", bytes });
  });

  it("rejects payloads that are not PDFs or are too big", () => {
    expect(parsePdfPayload({ type: "save", name: "a.pdf", bytes: bufferFrom("not a pdf") }, "save")).toBeNull();
    expect(parsePdfPayload({ type: "save", name: "a.pdf", bytes: pdfBuffer(MAX_PDF_BYTES + 1) }, "save")).toBeNull();
    expect(parsePdfPayload({ type: "save", name: "a.pdf", bytes: new ArrayBuffer(0) }, "save")).toBeNull();
  });

  it("rejects wrong types, bad names and non-ArrayBuffer bytes", () => {
    const bytes = pdfBuffer();
    expect(parsePdfPayload({ type: "open", name: "a.pdf", bytes }, "save")).toBeNull();
    expect(parsePdfPayload({ type: "save", name: "x".repeat(256), bytes }, "save")).toBeNull();
    expect(parsePdfPayload({ type: "save", name: 7, bytes }, "save")).toBeNull();
    expect(parsePdfPayload({ type: "save", name: "a.pdf", bytes: new Uint8Array(bytes) }, "save")).toBeNull();
    expect(parsePdfPayload({ type: "save", name: "a.pdf", bytes: "%PDF-1.7" }, "save")).toBeNull();
    expect(parsePdfPayload(null, "save")).toBeNull();
    expect(parsePdfPayload("save", "save")).toBeNull();
  });
});
