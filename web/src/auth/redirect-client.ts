import { PublicClientApplication } from "@azure/msal-browser";
import { AUTH_END_PATH, AUTHORITY, ENTRA_APP_ID } from "../config";

const TENANT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Standard MSAL client (auth code + PKCE, no secret) for the fallback auth window
 * used by Teams clients without NAA. The window's sessionStorage holds MSAL's
 * state between /auth-start and /auth-end and goes away when the window closes.
 *
 * Uses the user's tenant from the Teams context when available: a single-tenant
 * registration rejects the multi-tenant `organizations` endpoint in this flow
 * (AADSTS50194).
 */
export async function createRedirectClient(tenantId: string | undefined): Promise<PublicClientApplication> {
  const authority =
    tenantId && TENANT_ID.test(tenantId) ? `https://login.microsoftonline.com/${tenantId}` : AUTHORITY;
  const pca = new PublicClientApplication({
    auth: {
      clientId: ENTRA_APP_ID,
      authority,
      redirectUri: new URL(AUTH_END_PATH, location.origin).href,
    },
    cache: { cacheLocation: "sessionStorage" },
  });
  await pca.initialize();
  return pca;
}
