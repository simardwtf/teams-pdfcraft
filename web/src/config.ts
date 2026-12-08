/** Build-time configuration and fixed protocol values. */

export const ENTRA_APP_ID: string = __ENTRA_APP_ID__;
export const PDFCRAFT_VERSION: string = __PDFCRAFT_VERSION__;

/**
 * Site base path from project.config.json `basePath` ("/teams-pdfcraft/" on
 * GitHub Pages), injected by vite.config.ts (the same value as Vite's `base`,
 * which Vitest does not apply to import.meta.env.BASE_URL). Every page, asset and
 * the engine live under it; only the NAA `brk-multihub://` redirect URI is the bare origin.
 */
export const BASE_PATH: string = __BASE_PATH__;

/** Routes under BASE_PATH. Pages are directory indexes, so they end with "/". */
export const TAB_ROUTE = "tab/";
export const CHANNEL_TAB_ROUTE = "tab/?mode=channel";
/** Fallback auth pages (non-NAA Teams clients). */
export const AUTH_START_ROUTE = "auth-start/";
export const AUTH_END_ROUTE = "auth-end/";
export const SUPPORT_ROUTE = "support/";

/** Absolute URL of a route under the site base path (`route` has no leading slash). */
export function appUrl(route: string, origin: string = location.origin): string {
  return new URL(`${BASE_PATH}${route}`, origin).href;
}

/** Organizational accounts only (work or school), any tenant: the registration is multitenant. */
export const AUTHORITY = "https://login.microsoftonline.com/organizations";

/**
 * Delegated Microsoft Graph scopes. Order matters: it must match
 * teams-app/manifest.json webApplicationInfo.nestedAppAuthInfo[0].scopes so the
 * host can serve its prefetched NAA token.
 */
export const GRAPH_SCOPES: readonly string[] = ["Files.ReadWrite.All", "User.Read", "offline_access"];

/** Same-origin PdfCraft iframe in its built-in parent-host mode. */
export function engineUrl(origin: string = location.origin): string {
  return appUrl(`pdfcraft/${encodeURIComponent(PDFCRAFT_VERSION)}/?host=parent`, origin);
}
