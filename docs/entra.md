# Entra app registration (manual, once)

Nothing here is automated, and no tenant login is used by this repo. Register the app yourself, then put its Application (client) ID in `project.config.json` as `entraAppId`. The tab uses Nested App Authentication (NAA) with MSAL.js: no backend, no client secret, no certificate, no On-Behalf-Of.

The app is served from `https://simardwtf.github.io/teams-pdfcraft/`. Every page is under that base path; only the NAA broker redirect URI is the bare origin.

## 1. Register

Entra admin center, App registrations, New registration, in the publisher's tenant.

- Name: the app's public name, "simardwtf PDF Sign" (users see it on the consent prompt).
- Supported account types: **Accounts in any organizational directory (multitenant)**. Store distribution installs the app in other organizations' tenants, and the tab uses the `organizations` authority. Personal Microsoft accounts are not supported.
- Public client; do not create a client secret or certificate.
- Branding & properties: set the home page URL to `https://simardwtf.github.io/teams-pdfcraft/`, the terms of service URL to `https://simardwtf.github.io/teams-pdfcraft/terms/` and the privacy statement URL to `https://simardwtf.github.io/teams-pdfcraft/privacy/` (the same URLs as the Teams manifest).
- Publisher verification: required for the Teams Store (see `docs/store-submission.md`). It needs a verified Microsoft AI Cloud Partner Program (MPN) ID linked to the registration and a publisher domain set in this registration. Not done.

## 2. Authentication: Single-page application platform

Add the platform "Single-page application" and these redirect URIs. The `brk-multihub` entries must be a bare origin with no path (Microsoft rejects sub-paths, and the Store requires the domain to match `validDomains`).

```
brk-multihub://simardwtf.github.io                       (NAA broker)
https://simardwtf.github.io/teams-pdfcraft/auth-end/     (fallback sign-in, older Teams clients)
brk-multihub://localhost:53000                           (local dev only)
https://localhost:53000/teams-pdfcraft/auth-end/         (fallback, local dev only)
```

Remove the two `localhost` entries before submitting to the Store if you do not need local development against this registration (a separate dev registration is cleaner).

Note: `brk-multihub://simardwtf.github.io` covers the whole `simardwtf.github.io` origin, which also serves any other GitHub Pages project of the `simardwtf` account. Only publish trusted projects there.

## 3. API permissions (delegated, Microsoft Graph)

- `Files.ReadWrite.All`
- `User.Read`
- `offline_access`

Why `Files.ReadWrite.All`: a channel's Files folder lives in the team's (or private/shared channel's) SharePoint library, and `Files.ReadWrite` only covers the signed-in user's own OneDrive. Delegated `.All` only reaches files the user can already open.

Do not add `Sites.ReadWrite.All`, `Sites.Read.All` or any application permission.

## 4. Consent

These delegated permissions do not require admin consent by default. Whether users can consent themselves depends on each customer tenant's user-consent settings; many managed tenants allow user consent only for verified publishers or low-risk permissions, or block it. In that case an administrator of the customer tenant grants consent once, either from the app's **Permissions** page in the Teams admin center (shown because the manifest declares `webApplicationInfo`) or from Enterprise applications in Entra.

## 5. Not needed

No "Expose an API" step, no Application ID URI, no custom scope, no pre-authorized client applications. Those are for classic Teams SSO with OBO, which this project does not use. The manifest `webApplicationInfo` therefore has `id` plus `nestedAppAuthInfo`, with no `resource`.

## How the tab signs in

- Teams clients that support NAA (`nestedAppAuth.isNAAChannelRecommended()` is true): TeamsJS is initialized first, then MSAL `createNestablePublicClientApplication` with authority `https://login.microsoftonline.com/organizations`, `acquireTokenSilent` (account from `getActiveAccount`, else `getAccount` by the Teams context's login hint and tenant id), then `acquireTokenPopup` on `InteractionRequiredAuthError` or no account. Scopes, in this order: `Files.ReadWrite.All`, `User.Read`, `offline_access`. The manifest's `webApplicationInfo.nestedAppAuthInfo` lists the same scopes in the same order and `brk-multihub://simardwtf.github.io` so Teams web and desktop can prefetch the token; any mismatch only disables prefetch. `web/src/config.test.ts` checks that the manifest and the code agree.
- Older clients: `authentication.authenticate()` opens `/teams-pdfcraft/auth-start/`, which runs a standard MSAL redirect (auth code + PKCE) to `/teams-pdfcraft/auth-end/`; that page hands the access token and its expiry back with `authentication.notifySuccess`. The fallback uses the user's tenant from the Teams context as authority (`https://login.microsoftonline.com/<tenantId>`), which works for any customer tenant of a multitenant registration.
- Tokens stay in memory (tab) or in MSAL's cache in session storage; the fallback window's sessionStorage disappears with the window. Tokens are never logged.

## Shared channels

In private and shared channels the tab uses the channel's host team (`channel.ownerGroupId`) to find the channel's Files folder. External members of a shared channel (users from another tenant) are not supported: their token is issued by their home tenant, so the host tenant's files are not reachable and the tab shows the Graph error.

## To validate at runtime (cannot be checked offline)

- NAA sign-in and consent from a second tenant (not the publisher's) with the multitenant registration.
- The consent prompt appears on first use; in tenants that block user consent, an administrator must grant it first.
