export type AuthState =
  | { status: "checking"; everSignedIn: boolean }
  | { status: "signed-in" }
  | { status: "signed-out"; message: string; everSignedIn: boolean };

/**
 * What the tab shows for an auth state. Once the user has signed in, losing the
 * token must not unmount the content (an open editor holds unsaved signed bytes):
 * sign-in then appears as a banner above it.
 */
export type AuthLayout = "loading" | "sign-in-page" | "content" | "content-with-sign-in-banner";

export function authLayout(auth: AuthState): AuthLayout {
  switch (auth.status) {
    case "signed-in":
      return "content";
    case "checking":
      return auth.everSignedIn ? "content" : "loading";
    case "signed-out":
      return auth.everSignedIn ? "content-with-sign-in-banner" : "sign-in-page";
  }
}

export function wasSignedIn(auth: AuthState): boolean {
  return auth.status === "signed-in" || auth.everSignedIn;
}
