# Teams Store submission (draft and evidence checklist)

Status: **not submitted, not approved.** Nothing in this repository has been sent to Partner Center, and no Store install link exists. Do not publish an install link or "available in the Teams Store" claim until Microsoft has approved and listed the app.

Requirements below come from Microsoft Learn as read on 2026-12-08:
[Teams Store validation guidelines](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/deploy-and-publish/appsource/prepare/teams-store-validation-guidelines),
[Prepare for Teams Store submission](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/deploy-and-publish/appsource/prepare/submission-checklist),
[NAA for Teams](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/authentication/nested-authentication),
[Shared and private channels](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/build-and-test/shared-channels).
Re-check them before submitting; they change.

## Distribution model

- Multitenant: one Entra registration ("Accounts in any organizational directory", see `docs/entra.md`) and one Teams app id (`97a4dbee-e014-48f6-bd09-85e4ddd399aa`) for every customer tenant.
- No backend and no per-tenant setup. Each customer tenant consents to the delegated Graph permissions (user or admin consent, depending on its policy).
- Hosting: `https://simardwtf.github.io/teams-pdfcraft/` (GitHub Pages, noncommercial, no charge).

## Listing draft (must match the manifest exactly)

| Field | Value |
|---|---|
| App name | `simardwtf PDF Sign` (manifest `name.short`; full: `simardwtf PDF Sign: open, sign visually, save a copy`) |
| Developer name | `simardwtf` (manifest `developer.name`; must equal the Partner Center publisher display name, else change both) |
| Short description | Open a PDF from OneDrive or channel files, sign it visually, save a copy. |
| Long description | manifest `description.full` (audience, value, scopes, limitations, requirements, consent, privacy, support link) |
| Category | Files and documents (secondary: Productivity) |
| Website | `https://simardwtf.github.io/teams-pdfcraft/` |
| Privacy policy | `https://simardwtf.github.io/teams-pdfcraft/privacy/` |
| Terms of use | `https://simardwtf.github.io/teams-pdfcraft/terms/` |
| Support | `https://simardwtf.github.io/teams-pdfcraft/support/` |
| Pricing | No charge, no in-app purchases (do not use the word "free" in the listing) |
| Languages | English only (no `localizationInfo`) |
| Markets | All (no region dependency) |

Naming rules applied: the name prefixes the common noun with the developer name, does not contain "Teams", "Microsoft", "OneDrive" or other Microsoft product names, and does not lead with a core Teams feature. The previous name "PDF" and developer "Teams PdfCraft" did not meet them. "PdfCraft" (an upstream project's name) is not used in the app name.

## Manifest requirements (status)

| Requirement | Status |
|---|---|
| Public schema, not preview | 1.31 (validated by `atk validate` in `pnpm package:teams`) |
| Channel-enabled apps: schema ≥ 1.25 and `"supportsChannelFeatures": "tier1"` (new submissions since July 2026) | Set. The channel tab uses `channel.ownerGroupId` for private/shared channels. **Needs testing in standard, private and shared channels.** |
| Entra client id in `webApplicationInfo.id` | Placeholder `00000000-…` in source; `package:teams` substitutes `entraAppId`. Blocked on registration. |
| NAA prefetch: `brk-multihub://` prefix, no sub-path, domain equals `validDomains` | `brk-multihub://simardwtf.github.io`, `validDomains: ["simardwtf.github.io"]`; checked by `web/src/config.test.ts` |
| No domains outside the publisher's control, no wildcards | `simardwtf.github.io` is controlled by the `simardwtf` GitHub account. **Risk:** validators may treat a `github.io` subdomain as not publisher-owned. |
| Version is SemVer; bump on every resubmission | `1.0.0` |
| No extra files in the package | `appPackage.zip` holds `manifest.json`, `color.png`, `outline.png` only |
| Privacy, terms, website URLs identical in manifest and Partner Center | Yes, see table above |

## Policy pages (status)

| Rule | Status |
|---|---|
| Privacy: no auth, HTTPS, covers the app, data storage/retention/deletion, security controls | `web/privacy.html` |
| Privacy: **must include your contact information** | **Missing.** Only GitHub Issues is listed, and filing an issue needs a GitHub sign-in. Add a publisher contact email (or web form without sign-in). |
| Terms: specific to the offering, HTTPS, no auth | `web/terms.html` |
| Terms: **must be hosted on your own domain** | **Risk / likely fail** on `simardwtf.github.io`. A publisher-owned custom domain fixes it (then update manifest URLs, `validDomains`, NAA redirect and Entra redirect URIs together). |
| Terms/privacy: legal publisher identity | **Missing.** The pages name only the GitHub account. Add the legal name of the person or entity responsible, and governing law if desired, once the owner decides. |
| Support: no auth, contact details or a way to raise a ticket; if on GitHub, owned by the publisher | Support page is public and links GitHub Issues on the publisher's repository; **filing an issue requires a GitHub sign-in.** Needs an email or no-sign-in form. |
| No commerce UI or store links in privacy/terms | None |

## Account and certification steps (owner only, not done)

1. Partner Center account enrolled in the Microsoft 365 and Copilot program (developer account).
2. **Publisher verification** of the Entra registration (verified Microsoft AI Cloud Partner Program ID, publisher domain). Required for Teams Store listing.
3. **Publisher attestation** (Microsoft 365 App Compliance). Required; for a new app it can only be completed after the app is listed.
4. Accept the Microsoft Commercial Marketplace / Store terms in Partner Center. Only the owner can do this; this repository does not.

## Testing package for Microsoft validators (to produce, none exists yet)

- **Test tenant** configured for the app, with consent granted, sample PDFs in a OneDrive, a standard channel, a private channel and a shared channel.
- **Accounts:** one admin account and at least one non-admin account; at least one account not pre-configured, to test the first-run consent experience.
- **Test notes** (draft):
  1. Install the app, open the personal tab, select Sign in, accept consent.
  2. Open a PDF from Recent or Search, sign with Fill & Sign, Save. Expect `<name>_signed.pdf` in the same folder and a link to it; the original is unchanged.
  3. Save again: expect `<name>_signed-2.pdf`.
  4. Add the tab to a standard channel (config page, Save), repeat with a channel file; repeat in a private and a shared channel.
  5. Unsupported: group chat, meetings, external shared-channel members (documented).
- **Demo video** (YouTube or Vimeo URL) of the end-to-end flow: not recorded.
- **Screenshots:** 1366×768 PNG/JPEG/GIF, ≤ 1,024 KB, up to five, showing the tab inside Teams chrome, at least one on mobile recommended. None exist; capture them from a real tenant. Do not fabricate or mock them.

## Functional requirements to verify before submission

| Requirement | Status |
|---|---|
| Tab gives value beyond hosting a website | Yes: Graph-integrated open/sign/save workflow |
| Sign-in experience clear, consent failures explained | Signed-out/consent state in the tab; support page explains admin consent |
| Way forward for new users and admin dependency called out (manifest, listing, first run) | Long description and support page mention admin consent; config page links to support |
| Fully responsive on Teams mobile (Android, iOS); graceful failure where unsupported | **Not tested.** The PdfCraft editor is a desktop-oriented canvas UI; test on mobile and add a graceful message if it does not work |
| Graceful failure on unsupported browsers | **Not tested** (WebAssembly is required) |
| App works in Teams web, desktop; extended Microsoft 365 hosts not declared | Teams only |
| Run the [Teams app validation tool](https://dev.teams.microsoft.com/tools/store-validation) on `appPackage.zip` and complete its preliminary checklist | **Not run** |

## Evidence to keep with the submission

- `appPackage.zip` built by `pnpm package:teams` with the real `entraAppId`, and its validation tool report.
- Output of `pnpm verify` and `pnpm check:live https://simardwtf.github.io/teams-pdfcraft/` against the deployed site.
- Publisher verification screenshot from Entra (blue badge) once done.
- The test notes, account list and demo video URL above.
