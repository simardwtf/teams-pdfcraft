/** Build-time configuration and fixed protocol values. */

export const ENTRA_APP_ID: string = __ENTRA_APP_ID__;
export const PDFCRAFT_VERSION: string = __PDFCRAFT_VERSION__;

/** Organizational accounts only (work or school). */
export const AUTHORITY = "https://login.microsoftonline.com/organizations";

/**
 * Delegated Microsoft Graph scopes. Order matters: it must match
 * teams-app/manifest.json webApplicationInfo.nestedAppAuthInfo[0].scopes so the
 * host can serve its prefetched NAA token.
 */
export const GRAPH_SCOPES: readonly string[] = ["Files.ReadWrite.All", "User.Read", "offline_access"];

/** Same-origin PdfCraft iframe in its built-in parent-host mode. */
export function engineUrl(origin: string = location.origin): string {
  return `${origin}/pdfcraft/${encodeURIComponent(PDFCRAFT_VERSION)}/?host=parent`;
}

/** Fallback auth pages (non-NAA Teams clients). */
export const AUTH_START_PATH = "/auth-start";
export const AUTH_END_PATH = "/auth-end";
