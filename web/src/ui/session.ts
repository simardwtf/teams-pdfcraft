import { createContext, useContext } from "react";
import type { GraphClient } from "../graph";

export interface Session {
  client: GraphClient;
  /**
   * Routes an error: a sign-in/consent error switches the tab to the signed-out
   * state and returns true; anything else returns false for the caller to show.
   */
  handleAuthError(error: unknown): boolean;
  /** Increments after every successful sign-in, so views can retry work paused for sign-in. */
  signInGeneration: number;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession outside SessionContext");
  return session;
}
