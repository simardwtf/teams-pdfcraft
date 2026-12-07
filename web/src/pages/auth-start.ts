import { authentication } from "@microsoft/teams-js";
import { createRedirectClient } from "../auth/redirect-client";
import { AUTH_END_PATH, GRAPH_SCOPES } from "../config";
import { initializeTeams } from "../teams";
import { showAuthStatus } from "./auth-status";

/** Fallback sign-in, step 1: redirect the Teams auth window to Microsoft Entra ID. */
async function start(): Promise<void> {
  const context = await initializeTeams();
  const pca = await createRedirectClient(context.user?.tenant?.id);
  await pca.acquireTokenRedirect({
    scopes: [...GRAPH_SCOPES],
    loginHint: context.user?.loginHint,
    redirectUri: new URL(AUTH_END_PATH, location.origin).href,
  });
}

start().catch((error: unknown) => {
  console.error("Sign-in could not start", error instanceof Error ? error.message : error);
  showAuthStatus("Sign-in could not start. Close this window and try again.");
  try {
    authentication.notifyFailure("auth_start_failed");
  } catch {
    // Not inside a Teams auth window: the message above is all we can do.
  }
});
