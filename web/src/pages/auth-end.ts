import { authentication } from "@microsoft/teams-js";
import { serializeFallbackTokenResult } from "../auth/fallback-result";
import { createRedirectClient } from "../auth/redirect-client";
import { initializeTeams } from "../teams";
import { showAuthStatus } from "./auth-status";

/** Fallback sign-in, step 2: finish the redirect and hand the token back to the tab. */
async function finish(): Promise<void> {
  const context = await initializeTeams();
  const pca = await createRedirectClient(context.user?.tenant?.id);
  const result = await pca.handleRedirectPromise({ navigateToLoginRequestUrl: false });
  if (!result?.accessToken || !result.expiresOn) {
    authentication.notifyFailure("no_token");
    return;
  }
  authentication.notifySuccess(
    serializeFallbackTokenResult({ accessToken: result.accessToken, expiresOn: result.expiresOn.getTime() }),
  );
}

finish().catch((error: unknown) => {
  // Log the error type and message only, never a token or the URL fragment.
  console.error("Sign-in did not complete", error instanceof Error ? `${error.name}: ${error.message}` : error);
  showAuthStatus("Sign-in did not complete. Close this window and try again.");
  try {
    authentication.notifyFailure("auth_end_failed");
  } catch {
    // Not inside a Teams auth window.
  }
});
