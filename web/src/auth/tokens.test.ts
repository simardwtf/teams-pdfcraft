import { describe, expect, it, vi } from "vitest";
import {
  BrowserAuthError,
  ClientAuthError,
  ClientAuthErrorCodes,
  InteractionRequiredAuthError,
  type AuthenticationResult,
} from "@azure/msal-browser";
import { NestedTokenProvider, SignInRequiredError, type NestedClient } from "./tokens";

const result = (accessToken: string) => ({ accessToken }) as AuthenticationResult;

function fakeClient(silent: () => Promise<AuthenticationResult>, popup: () => Promise<AuthenticationResult>) {
  const client = {
    getActiveAccount: vi.fn(() => null),
    getAccount: vi.fn(() => null),
    acquireTokenSilent: vi.fn(silent),
    acquireTokenPopup: vi.fn(popup),
  } satisfies NestedClient;
  return client;
}

const context = { user: { id: "u", loginHint: "user@contoso.com", tenant: { id: "t" } } };

describe("NestedTokenProvider", () => {
  it("falls back to the popup when the host has no account (no_account_found)", async () => {
    const client = fakeClient(
      () => Promise.reject(new ClientAuthError(ClientAuthErrorCodes.noAccountFound, "test-correlation")),
      () => Promise.resolve(result("interactive")),
    );
    const provider = new NestedTokenProvider(client, context);
    await expect(provider.getToken({ forceRefresh: false })).resolves.toBe("interactive");
    expect(client.acquireTokenPopup).toHaveBeenCalledTimes(1);
  });

  it("falls back to the popup on InteractionRequiredAuthError", async () => {
    const client = fakeClient(
      () => Promise.reject(new InteractionRequiredAuthError("consent_required", "test-correlation")),
      () => Promise.resolve(result("interactive")),
    );
    await expect(new NestedTokenProvider(client, context).getToken({ forceRefresh: false })).resolves.toBe(
      "interactive",
    );
  });

  it("does not open a popup for other silent failures", async () => {
    const client = fakeClient(
      () => Promise.reject(new BrowserAuthError("no_network_connectivity", "test-correlation")),
      () => Promise.resolve(result("interactive")),
    );
    await expect(new NestedTokenProvider(client, context).getToken({ forceRefresh: false })).rejects.toBeInstanceOf(
      SignInRequiredError,
    );
    expect(client.acquireTokenPopup).not.toHaveBeenCalled();
  });

  it("signIn goes straight to the popup, even when silent would fail", async () => {
    const client = fakeClient(
      () => Promise.reject(new BrowserAuthError("no_network_connectivity", "test-correlation")),
      () => Promise.resolve(result("interactive")),
    );
    await new NestedTokenProvider(client, context).signIn();
    expect(client.acquireTokenSilent).not.toHaveBeenCalled();
    expect(client.acquireTokenPopup).toHaveBeenCalledWith(expect.objectContaining({ loginHint: "user@contoso.com" }));
  });

  it("reports a cancelled popup as sign-in required", async () => {
    const client = fakeClient(
      () => Promise.reject(new ClientAuthError(ClientAuthErrorCodes.noAccountFound, "test-correlation")),
      () => Promise.reject(new ClientAuthError(ClientAuthErrorCodes.userCanceled, "test-correlation")),
    );
    await expect(new NestedTokenProvider(client, context).signIn()).rejects.toBeInstanceOf(SignInRequiredError);
  });
});
