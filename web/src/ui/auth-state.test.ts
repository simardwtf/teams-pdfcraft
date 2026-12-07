import { describe, expect, it } from "vitest";
import { authLayout, wasSignedIn } from "./auth-state";

describe("authLayout", () => {
  it("keeps content mounted when the token is lost after a sign-in", () => {
    expect(authLayout({ status: "signed-out", message: "x", everSignedIn: true })).toBe("content-with-sign-in-banner");
    expect(authLayout({ status: "checking", everSignedIn: true })).toBe("content");
  });

  it("shows the sign-in page before the first sign-in", () => {
    expect(authLayout({ status: "checking", everSignedIn: false })).toBe("loading");
    expect(authLayout({ status: "signed-out", message: "x", everSignedIn: false })).toBe("sign-in-page");
  });

  it("does not count a failed first sign-in as signed in", () => {
    expect(wasSignedIn({ status: "signed-out", message: "x", everSignedIn: false })).toBe(false);
    expect(wasSignedIn({ status: "signed-in" })).toBe(true);
  });
});
