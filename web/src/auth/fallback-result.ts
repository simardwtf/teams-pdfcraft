/**
 * Payload /auth-end hands back to the tab through authentication.notifySuccess.
 * Only the access token and its expiry cross; nothing is persisted by the tab.
 */
export interface FallbackTokenResult {
  accessToken: string;
  /** Milliseconds since epoch. */
  expiresOn: number;
}

export function serializeFallbackTokenResult(result: FallbackTokenResult): string {
  return JSON.stringify({ accessToken: result.accessToken, expiresOn: result.expiresOn });
}

export function parseFallbackTokenResult(raw: unknown): FallbackTokenResult | null {
  if (typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  if (!("accessToken" in parsed) || !("expiresOn" in parsed)) return null;
  const { accessToken, expiresOn } = parsed;
  if (typeof accessToken !== "string" || accessToken.length === 0) return null;
  if (typeof expiresOn !== "number" || !Number.isFinite(expiresOn)) return null;
  return { accessToken, expiresOn };
}
