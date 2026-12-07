import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Title3,
  Text,
  tokens,
} from "@fluentui/react-components";
import { app } from "@microsoft/teams-js";
import { SignInRequiredError, type TokenProvider } from "../auth/tokens";
import { createGraphClient, type PdfListItem } from "../graph";
import { channelOf } from "../teams";
import { ChannelBrowser } from "./ChannelBrowser";
import { Loading } from "./common";
import { authLayout, wasSignedIn, type AuthState } from "./auth-state";
import { Editor } from "./Editor";
import { PersonalBrowser } from "./PersonalBrowser";
import { SessionContext, type Session } from "./session";

const useStyles = makeStyles({
  root: { boxSizing: "border-box", height: "100%", padding: "12px 16px", display: "flex", flexDirection: "column" },
  signIn: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "12px", maxWidth: "520px" },
  muted: { color: tokens.colorNeutralForeground3 },
  banner: { marginBottom: "8px", flexShrink: 0 },
});

export function App({ context, tokens: provider }: { context: app.Context; tokens: TokenProvider }) {
  const styles = useStyles();
  const [auth, setAuth] = useState<AuthState>({ status: "checking", everSignedIn: false });
  /** Bumped on every successful sign-in: lists reload, a paused save retries. */
  const [signInGeneration, setSignInGeneration] = useState(0);
  const [open, setOpen] = useState<{ item: PdfListItem; key: number } | null>(null);

  const channel = channelOf(context);
  const wantsChannel = new URLSearchParams(location.search).get("mode") === "channel";

  const signedOut = useCallback((message: string) => {
    setAuth((a) => ({ status: "signed-out", message, everSignedIn: wasSignedIn(a) }));
  }, []);

  const handleAuthError = useCallback(
    (error: unknown) => {
      if (!(error instanceof SignInRequiredError)) return false;
      signedOut(error.message);
      return true;
    },
    [signedOut],
  );

  // One client per provider: a re-sign-in must not reset views (or re-download an open document).
  const client = useMemo(() => createGraphClient({ getToken: (request) => provider.getToken(request) }), [provider]);
  const session = useMemo<Session>(
    () => ({ client, handleAuthError, signInGeneration }),
    [client, handleAuthError, signInGeneration],
  );

  const finishSignIn = useCallback(
    (attempt: Promise<unknown>) => {
      setAuth((a) => ({ status: "checking", everSignedIn: wasSignedIn(a) }));
      attempt.then(
        () => {
          setAuth({ status: "signed-in" });
          setSignInGeneration((n) => n + 1);
        },
        (error: unknown) => signedOut(error instanceof Error ? error.message : String(error)),
      );
    },
    [signedOut],
  );

  // On load: silent first; interactive only when MSAL says interaction is required.
  useEffect(() => finishSignIn(provider.getToken({ forceRefresh: false })), [provider, finishSignIn]);

  // User clicked "Sign in": go straight to the interactive flow, inside the click.
  const signIn = () => finishSignIn(provider.signIn());

  // The shell has rendered: let Teams drop its loading indicator.
  useEffect(() => {
    void app.notifySuccess();
  }, []);

  const layout = authLayout(auth);
  const message = auth.status === "signed-out" ? auth.message : "";

  let body;
  if (wantsChannel && !channel) {
    body = (
      <MessageBar intent="error" layout="multiline">
        <MessageBarBody>
          <MessageBarTitle>No channel</MessageBarTitle>
          This tab was opened in channel mode, but Teams did not provide a team and channel.
        </MessageBarBody>
      </MessageBar>
    );
  } else if (layout === "loading") {
    body = <Loading label="Signing in…" />;
  } else if (layout === "sign-in-page") {
    body = (
      <div className={styles.signIn}>
        <Title3 as="h1">Sign in to open your PDFs</Title3>
        <Text>
          This app reads and writes files you can already open in OneDrive and Teams channels (Microsoft Graph
          permissions: Files.ReadWrite.All, User.Read). The first time, you or an administrator may need to accept these
          permissions.
        </Text>
        <Text className={styles.muted}>{message}</Text>
        <Button appearance="primary" onClick={signIn}>
          Sign in
        </Button>
      </div>
    );
  } else {
    // Content stays mounted while signed out again: an open editor keeps its document and pending save.
    let content;
    if (open) {
      content = (
        <Editor
          key={open.key}
          item={open.item}
          onClose={() => setOpen(null)}
          onReopen={() => setOpen({ item: open.item, key: open.key + 1 })}
        />
      );
    } else if (channel) {
      content = (
        <ChannelBrowser
          key={signInGeneration}
          groupId={channel.groupId}
          channelId={channel.channelId}
          onOpen={(item) => setOpen({ item, key: 0 })}
        />
      );
    } else {
      content = <PersonalBrowser key={signInGeneration} onOpen={(item) => setOpen({ item, key: 0 })} />;
    }
    body = (
      <>
        {layout === "content-with-sign-in-banner" && (
          <MessageBar intent="warning" layout="multiline" className={styles.banner}>
            <MessageBarBody>
              <MessageBarTitle>Sign in again</MessageBarTitle>
              {message} Your open document and any pending save are kept.
            </MessageBarBody>
            <MessageBarActions>
              <Button appearance="primary" onClick={signIn}>
                Sign in
              </Button>
            </MessageBarActions>
          </MessageBar>
        )}
        {auth.status === "checking" && <Loading label="Signing in…" />}
        {content}
      </>
    );
  }

  return (
    <SessionContext.Provider value={session}>
      <main className={styles.root}>{body}</main>
    </SessionContext.Provider>
  );
}
