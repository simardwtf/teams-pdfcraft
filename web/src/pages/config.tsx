import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { makeStyles, MessageBar, MessageBarBody, MessageBarTitle, Text, Title3 } from "@fluentui/react-components";
import { app, pages } from "@microsoft/teams-js";
import { appUrl, CHANNEL_TAB_ROUTE, SUPPORT_ROUTE } from "../config";
import { initializeTeams } from "../teams";
import { Loading } from "../ui/common";
import { TeamsFluentProvider } from "../ui/theme";

const useStyles = makeStyles({
  root: { padding: "16px", display: "flex", flexDirection: "column", gap: "12px", maxWidth: "560px" },
});

type State = { status: "loading" } | { status: "ready"; theme: string } | { status: "error"; message: string };

/** Channel tab configuration: one fixed content URL, saved as soon as the user clicks Save. */
function Config() {
  const styles = useStyles();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    initializeTeams().then(
      (context) => {
        const contentUrl = appUrl(CHANNEL_TAB_ROUTE);
        pages.config.registerOnSaveHandler((saveEvent) => {
          pages.config
            .setConfig({
              entityId: "pdfcraft-channel",
              contentUrl,
              websiteUrl: contentUrl,
              suggestedDisplayName: "PDF",
            })
            .then(
              () => saveEvent.notifySuccess(),
              (error: unknown) => saveEvent.notifyFailure(error instanceof Error ? error.message : String(error)),
            );
        });
        pages.config.setValidityState(true);
        setState({ status: "ready", theme: context.app.theme });
        void app.notifySuccess();
      },
      (error: unknown) => setState({ status: "error", message: error instanceof Error ? error.message : String(error) }),
    );
  }, []);

  return (
    <TeamsFluentProvider initialTheme={state.status === "ready" ? state.theme : undefined}>
      <div className={styles.root}>
        {state.status === "loading" && <Loading label="Loading…" />}
        {state.status === "error" && (
          <MessageBar intent="error" layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>Cannot configure</MessageBarTitle>
              {state.message}
            </MessageBarBody>
          </MessageBar>
        )}
        {state.status === "ready" && (
          <>
            <Title3 as="h1">PDF tab</Title3>
            <Text>
              Members can open PDFs from this channel’s Files folder, sign them visually in PdfCraft, and save a signed
              copy as a new file next to the original. Originals are never overwritten.
            </Text>
            <Text>Select Save to add the tab.</Text>
            <Text>
              Help and contact:{" "}
              <a href={appUrl(SUPPORT_ROUTE)} target="_blank" rel="noopener noreferrer">
                support page
              </a>
            </Text>
          </>
        )}
      </div>
    </TeamsFluentProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Config />
  </StrictMode>,
);
