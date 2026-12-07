// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_NAME_ATTEMPTS, signedFileName } from "./naming";

describe("signedFileName", () => {
  it.each([
    ["Contract.pdf", "Contract_signed.pdf"],
    ["a.PDF", "a_signed.pdf"],
    ["a.Pdf", "a_signed.pdf"],
    ["a.pdf.pdf", "a.pdf_signed.pdf"],
    ["a_signed.pdf", "a_signed_signed.pdf"],
    ["a_signed-2.pdf", "a_signed-2_signed.pdf"],
    ["report", "report_signed.pdf"],
    ["archive.tar", "archive.tar_signed.pdf"],
    [".pdf", "_signed.pdf"],
    ["Ünïcødé 契約書 📄.pdf", "Ünïcødé 契約書 📄_signed.pdf"],
  ])("%s -> %s", (source, expected) => {
    expect(signedFileName(source, 1)).toBe(expected);
  });

  it("never equals the source name for any attempt", () => {
    const sources = [
      "a.PDF",
      "a.pdf",
      "a.pdf.pdf",
      "a_signed.pdf",
      "a_signed-2.pdf",
      "A_SIGNED.PDF",
      "no-extension",
      "_signed.pdf",
      "契約書.pdf",
      "x".repeat(250) + ".pdf",
    ];
    for (const source of sources) {
      for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
        const name = signedFileName(source, attempt);
        expect(name).not.toBe(source);
        expect(name.toLowerCase()).not.toBe(source.toLowerCase());
      }
    }
  });

  it("counts _signed, _signed-2, _signed-3 ... _signed-50 and stops there", () => {
    expect(MAX_NAME_ATTEMPTS).toBe(50);
    expect(signedFileName("a.pdf", 1)).toBe("a_signed.pdf");
    expect(signedFileName("a.pdf", 2)).toBe("a_signed-2.pdf");
    expect(signedFileName("a.pdf", 3)).toBe("a_signed-3.pdf");
    expect(signedFileName("a.pdf", 50)).toBe("a_signed-50.pdf");
    expect(() => signedFileName("a.pdf", 51)).toThrow(RangeError);
    expect(() => signedFileName("a.pdf", 0)).toThrow(RangeError);
    expect(() => signedFileName("a.pdf", 1.5)).toThrow(RangeError);
  });
});
