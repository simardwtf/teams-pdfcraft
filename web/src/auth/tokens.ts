import {
  ClientAuthError,
  ClientAuthErrorCodes,
  createNestablePublicClientApplication,
  InteractionRequiredAuthError,
  type AccountInfo,
  type IPublicClientApplication,
} from "@azure/msal-browser";
import { authentication, nestedAppAuth, type app } from "@microsoft/teams-js";
import { AUTH_START_PATH, AUTHORITY, ENTRA_APP_ID, GRAPH_SCOPES } from "../config";
import { parseFallbackTokenResult } from "./fallback-result";

export interface GetTokenOptions {
  forceRefresh: boolean;
}

export interface TokenProvider {
  /** "naa": MSAL nested app auth through the Teams host; "fallback": Teams auth window + /auth-start. */
  readonly mode: "naa" | "fallback";
  /** Token for a Graph call: silent first, interactive only when the identity platform says so. */
  getToken(options: GetTokenOptions): Promise<string>;
  /** User clicked "Sign in": go straight to the interactive flow. */
  signIn(): Promise<void>;
}

/** The user must sign in or consent before Graph can be called (shown as the signed-out state). */
export class SignInRequiredError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SignInRequiredError";
  }
}

/** Builds the token provider for this Teams client. Call after app.initialize(). */
export async function createTokenProvider(context: app.Context): Promise<TokenProvider> {
  if (nestedAppAuth.isNAAChannelRecommended()) {
    const pca = await createNestablePublicClientApplication({
      auth: { clientId: ENTRA_APP_ID, authority: AUTHORITY },
    });
    return new NestedTokenProvider(pca, context);
  }
  return new FallbackTokenProvider();
}

/** The NAA client calls this provider uses (a seam for tests). */
export type NestedClient = Pick<
  IPublicClientApplication,
  "getActiveAccount" | "getAccount" | "acquireTokenSilent" | "acquireTokenPopup"
>;

/**
 * Silent failures that only an interactive sign-in can fix. Besides
 * InteractionRequiredAuthError (consent, MFA, expired session), the Teams host
 * answers ACCOUNT_UNAVAILABLE when it has no account for this app yet, which
 * MSAL surfaces as ClientAuthError "no_account_found".
 */
export function needsInteraction(error: unknown): boolean {
  if (error instanceof InteractionRequiredAuthError) return true;
  return error instanceof ClientAuthError && error.errorCode === ClientAuthErrorCodes.noAccountFound;
}

export class NestedTokenProvider implements TokenProvider {
  readonly mode = "naa";
  readonly #pca: NestedClient;
  readonly #loginHint: string | undefined;
  readonly #tenantId: string | undefined;

  constructor(pca: NestedClient, context: Pick<app.Context, "user">) {
    this.#pca = pca;
    this.#loginHint = context.user?.loginHint;
    this.#tenantId = context.user?.tenant?.id;
  }

  #account(): AccountInfo | undefined {
    const active = this.#pca.getActiveAccount();
    if (active) return active;
    if (!this.#loginHint) return undefined;
    return this.#pca.getAccount({ loginHint: this.#loginHint, tenantId: this.#tenantId }) ?? undefined;
  }

  async getToken({ forceRefresh }: GetTokenOptions): Promise<string> {
    const request = { scopes: [...GRAPH_SCOPES], account: this.#account(), forceRefresh };
    try {
      return (await this.#pca.acquireTokenSilent(request)).accessToken;
    } catch (error) {
      if (!needsInteraction(error)) {
        throw new SignInRequiredError("Sign-in did not complete. Try again.", { cause: error });
      }
    }
    return this.#interactive();
  }

  async signIn(): Promise<void> {
    await this.#interactive();
  }

  async #interactive(): Promise<string> {
    try {
      return (await this.#pca.acquireTokenPopup({ scopes: [...GRAPH_SCOPES], loginHint: this.#loginHint })).accessToken;
    } catch (error) {
      throw new SignInRequiredError("Sign in and accept the requested permissions to continue.", { cause: error });
    }
  }
}

/** Renew this long before expiry so a token never expires mid-upload. */
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

class FallbackTokenProvider implements TokenProvider {
  readonly mode = "fallback";
  #token: { accessToken: string; expiresOn: number } | undefined;
  #pending: Promise<string> | undefined;

  getToken({ forceRefresh }: GetTokenOptions): Promise<string> {
    if (!forceRefresh && this.#token && this.#token.expiresOn - EXPIRY_MARGIN_MS > Date.now()) {
      return Promise.resolve(this.#token.accessToken);
    }
    this.#pending ??= this.#authenticate().finally(() => {
      this.#pending = undefined;
    });
    return this.#pending;
  }

  async signIn(): Promise<void> {
    await this.getToken({ forceRefresh: true });
  }

  async #authenticate(): Promise<string> {
    this.#token = undefined;
    let raw: string;
    try {
      raw = await authentication.authenticate({
        url: new URL(AUTH_START_PATH, location.origin).href,
        width: 600,
        height: 535,
      });
    } catch (error) {
      throw new SignInRequiredError("Sign in and accept the requested permissions to continue.", { cause: error });
    }
    const token = parseFallbackTokenResult(raw);
    if (!token) throw new SignInRequiredError("Sign-in returned an unexpected result. Try again.");
    this.#token = token;
    return token.accessToken;
  }
}
