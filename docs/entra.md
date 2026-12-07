# Entra app registration (manual, once)

Nothing here is automated, and no tenant login is used by this repo. Register the app yourself, then put its Application (client) ID in `project.config.json` as `entraAppId`. The tab uses Nested App Authentication (NAA) with MSAL.js: no backend, no client secret, no certificate, no On-Behalf-Of.

`<host>` below is `publicHost` and `<project>` is `pagesProject` from `project.config.json`.

## 1. Register

Entra admin center, App registrations, New registration.

- Name: anything, for example "Teams PdfCraft".
- Supported account types: single tenant (or multitenant if you want it). The tab uses the `organizations` authority.
- Public client; do not create a client secret or certificate.

## 2. Authentication: Single-page application platform

Add the platform "Single-page application" and these redirect URIs. The `brk-multihub` entries must be a bare origin with no path.

```
brk-multihub://<host>
brk-multihub://<project>.pages.dev        (temporary, remove once DNS is live)
brk-multihub://localhost:53000            (local dev)
https://<host>/auth-end                   (fallback sign-in)
https://<project>.pages.dev/auth-end      (fallback, temporary)
https://localhost:53000/auth-end          (fallback, local dev)
```

## 3. API permissions (delegated, Microsoft Graph)

- `Files.ReadWrite.All`
- `User.Read`
- `offline_access`

Why `Files.ReadWrite.All`: a channel's Files folder lives in the team's SharePoint library, and `Files.ReadWrite` only covers the signed-in user's own OneDrive. Delegated `.All` only reaches files the user can already open.

Do not add `Sites.ReadWrite.All`, `Sites.Read.All` or any application permission.

## 4. Consent

These delegated permissions do not require admin consent by default. Whether users can consent themselves depends on the tenant's user-consent settings. Many managed tenants block user consent; in that case an administrator grants consent once (Enterprise applications, the app, Permissions, Grant admin consent).

## 5. Not needed

No "Expose an API" step, no Application ID URI, no custom scope, no pre-authorized client applications. Those are for classic Teams SSO with OBO, which this project does not use. The manifest `webApplicationInfo` therefore has `id` only (plus `nestedAppAuthInfo` where the schema supports it), with no `resource`.

## 6. After the custom domain works

Remove the two `<project>.pages.dev` redirect URIs here, and remove the `pages.dev` host from `validDomains` in `teams-app/manifest.json` (then re-run `pnpm package:teams` and upload the new package).

## How the tab signs in

- Teams clients that support NAA (`nestedAppAuth.isNAAChannelRecommended()` is true): MSAL `createNestablePublicClientApplication` with authority `https://login.microsoftonline.com/organizations`, `acquireTokenSilent`, then `acquireTokenPopup` on `InteractionRequiredAuthError`. Scopes, in this order: `Files.ReadWrite.All`, `User.Read`, `offline_access`. The manifest's `webApplicationInfo.nestedAppAuthInfo` lists the same scopes in the same order (and `brk-multihub://<host>`) so Teams can prefetch the token; any mismatch only disables prefetch.
- Older clients: `authentication.authenticate()` opens `/auth-start`, which runs a standard MSAL redirect (auth code + PKCE) to `/auth-end`; `/auth-end` hands the access token and its expiry back with `authentication.notifySuccess`. The fallback uses the user's tenant from the Teams context as authority (`https://login.microsoftonline.com/<tenantId>`), because a single-tenant registration rejects the `organizations` endpoint in a standard flow (AADSTS50194).
- Tokens stay in memory (tab) or in MSAL's default cache; the fallback window's sessionStorage disappears with the window. Tokens are never logged.

## To validate at runtime (cannot be checked offline)

- With a **single-tenant** registration, confirm NAA sign-in works with the `organizations` authority. If Teams reports AADSTS50194, either register the app as multitenant ("Accounts in any organizational directory") or switch `AUTHORITY` in `web/src/config.ts` to the tenant-specific URL.
- The consent prompt appears on first use; in tenants that block user consent, an administrator must grant it first.
