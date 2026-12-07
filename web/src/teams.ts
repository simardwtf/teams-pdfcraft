import { app } from "@microsoft/teams-js";

const INIT_TIMEOUT_MS = 10_000;

export class NotInTeamsError extends Error {
  constructor() {
    super("This page runs inside Microsoft Teams. Open the PDF app from Teams.");
    this.name = "NotInTeamsError";
  }
}

let initPromise: Promise<app.Context> | undefined;

/** app.initialize() then app.getContext(), once per page. Rejects with NotInTeamsError outside a Teams host. */
export function initializeTeams(): Promise<app.Context> {
  initPromise ??= (async () => {
    const { promise: timeout, reject } = Promise.withResolvers<never>();
    const timer = window.setTimeout(() => reject(new NotInTeamsError()), INIT_TIMEOUT_MS);
    try {
      await Promise.race([app.initialize(), timeout]);
    } catch (error) {
      if (error instanceof NotInTeamsError) throw error;
      console.error("Teams initialization failed", error);
      throw new NotInTeamsError();
    } finally {
      clearTimeout(timer);
    }
    return app.getContext();
  })();
  return initPromise;
}

export type TeamsTheme = "default" | "dark" | "contrast";

export function toTeamsTheme(theme: string | undefined): TeamsTheme {
  return theme === "dark" || theme === "contrast" ? theme : "default";
}

/** Channel mode needs both the team's group id and the channel id. */
export function channelOf(context: app.Context): { groupId: string; channelId: string } | null {
  const groupId = context.team?.groupId;
  const channelId = context.channel?.id;
  return groupId && channelId ? { groupId, channelId } : null;
}
