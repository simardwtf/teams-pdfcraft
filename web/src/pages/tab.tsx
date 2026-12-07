import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MessageBar, MessageBarBody, MessageBarTitle } from "@fluentui/react-components";
import { app } from "@microsoft/teams-js";
import { createTokenProvider, type TokenProvider } from "../auth/tokens";
import { initializeTeams } from "../teams";
import { App } from "../ui/App";
import { Loading } from "../ui/common";
import { TeamsFluentProvider } from "../ui/theme";

type Boot =
  | { status: "loading" }
  | { status: "ready"; context: app.Context; tokens: TokenProvider }
  | { status: "error"; message: string };

function Tab() {
  const [boot, setBoot] = useState<Boot>({ status: "loading" });

  useEffect(() => {
    initializeTeams()
      .then(async (context) => ({ context, tokens: await createTokenProvider(context) }))
      .then(
        ({ context, tokens }) => setBoot({ status: "ready", context, tokens }),
        (error: unknown) => {
          setBoot({ status: "error", message: error instanceof Error ? error.message : String(error) });
          // Show our error instead of Teams' loading indicator when Teams itself is up.
          if (app.isInitialized()) void app.notifySuccess();
        },
      );
  }, []);

  return (
    <TeamsFluentProvider initialTheme={boot.status === "ready" ? boot.context.app.theme : undefined}>
      {boot.status === "loading" && <Loading label="Loading…" />}
      {boot.status === "error" && (
        <MessageBar intent="error" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Cannot start</MessageBarTitle>
            {boot.message}
          </MessageBarBody>
        </MessageBar>
      )}
      {boot.status === "ready" && <App context={boot.context} tokens={boot.tokens} />}
    </TeamsFluentProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Tab />
  </StrictMode>,
);
