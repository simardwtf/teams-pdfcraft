import { useCallback, useEffect, useRef, useState } from "react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Link,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  ProgressBar,
  Text,
  tokens,
} from "@fluentui/react-components";
import { ArrowLeftRegular } from "@fluentui/react-icons";
import { engineUrl } from "../config";
import { listenToEngine, postOpen, postSaved, type EngineMessage } from "../engine/bridge";
import { openSourcePdf, saveSignedCopy, type PdfListItem, type SaveResult, type SourceSnapshot } from "../graph";
import { PdfValidationError } from "../pdf-safety";
import { ErrorBar, formatSize, Loading } from "./common";
import { SaveQueue, type SaveQueueState } from "./save-queue";
import { useSession } from "./session";

/** PdfCraft has this long to announce `ready` before the tab says it did not start. */
const ENGINE_START_TIMEOUT_MS = 90_000;

const useStyles = makeStyles({
  root: { display: "flex", flexDirection: "column", height: "100%", gap: "8px" },
  header: { display: "flex", alignItems: "center", gap: "8px", minHeight: "40px" },
  title: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flexGrow: 1 },
  bars: { display: "flex", flexDirection: "column", gap: "8px" },
  frameWrap: { position: "relative", flexGrow: 1, minHeight: "480px" },
  frame: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  overlay: {
    position: "absolute",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: tokens.colorNeutralBackground1,
  },
  details: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200, wordBreak: "break-all" },
});

type Download = { status: "loading" } | { status: "ok"; source: SourceSnapshot } | { status: "error"; error: unknown };
type Engine = "starting" | "ready" | "restarted" | "timeout";
type SaveState = SaveQueueState;

export function Editor({
  item,
  onClose,
  onReopen,
}: {
  item: PdfListItem;
  onClose: () => void;
  onReopen: () => void;
}) {
  const styles = useStyles();
  const { client, handleAuthError, signInGeneration } = useSession();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const bytesRef = useRef<ArrayBuffer | null>(null);
  const engineReadyRef = useRef(false);
  const sentRef = useRef(false);
  /** The download failed for sign-in; retry it after the next successful sign-in. */
  const downloadNeedsSignInRef = useRef(false);
  const [downloadAttempt, setDownloadAttempt] = useState(0);
  const [download, setDownload] = useState<Download>({ status: "loading" });
  const [engine, setEngine] = useState<Engine>("starting");
  const [engineError, setEngineError] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const sourceRef = useRef<SourceSnapshot | null>(null);

  const origin = location.origin;

  /** Sends the downloaded bytes once both the bytes and the engine are ready. The buffer is transferred. */
  const sendIfReady = useCallback(() => {
    const iframe = iframeRef.current;
    const bytes = bytesRef.current;
    const source = sourceRef.current;
    if (!iframe || !bytes || !source || !engineReadyRef.current || sentRef.current) return;
    sentRef.current = true;
    bytesRef.current = null;
    postOpen(iframe, origin, source.name, bytes);
  }, [origin]);

  // Download the original into memory.
  useEffect(() => {
    let live = true;
    setDownload({ status: "loading" });
    openSourcePdf(client, item.driveId, item.itemId).then(
      ({ source, bytes }) => {
        if (!live) return;
        sourceRef.current = source;
        bytesRef.current = bytes;
        console.info("Opened original", {
          name: source.name,
          driveId: source.driveId,
          itemId: source.id,
          eTag: source.eTag,
          size: source.size,
          lastModifiedDateTime: source.lastModifiedDateTime,
        });
        setDownload({ status: "ok", source });
        sendIfReady();
      },
      (error: unknown) => {
        if (!live) return;
        if (handleAuthError(error)) downloadNeedsSignInRef.current = true;
        else setDownload({ status: "error", error });
      },
    );
    return () => {
      live = false;
    };
  }, [client, item.driveId, item.itemId, handleAuthError, sendIfReady, downloadAttempt]);

  // Saves outlive sign-in failures: the queue keeps the signed bytes and retries them after sign-in.
  const queueRef = useRef<SaveQueue | null>(null);
  const saveDepsRef = useRef({ client, handleAuthError });
  saveDepsRef.current = { client, handleAuthError };
  queueRef.current ??= new SaveQueue({
    upload: (pending, onProgress) => {
      const source = sourceRef.current;
      if (!source) return Promise.reject(new Error("The original file is not open."));
      return saveSignedCopy(saveDepsRef.current.client, source, pending.bytes, { onProgress });
    },
    isAuthError: (error) => saveDepsRef.current.handleAuthError(error),
    onSaved: (pending, result) => {
      if (pending.id !== undefined && iframeRef.current) postSaved(iframeRef.current, origin, pending.id);
      if (!result.integrity.unchanged) {
        console.error("ORIGINAL FILE CHANGED OR COULD NOT BE VERIFIED after saving the signed copy", {
          itemId: sourceRef.current?.id,
          changes: result.integrity.changes,
          error: result.integrity.error,
        });
      }
    },
    onState: setSave,
  });
  const queue = queueRef.current;

  // After a successful sign-in: retry what was waiting for it.
  useEffect(() => {
    if (signInGeneration === 0) return;
    queue.resume();
    if (downloadNeedsSignInRef.current) {
      downloadNeedsSignInRef.current = false;
      setDownloadAttempt((n) => n + 1);
    }
  }, [signInGeneration, queue]);

  const onEngineMessage = useCallback(
    (message: EngineMessage) => {
      switch (message.kind) {
        case "ready":
          if (sentRef.current) {
            // The engine reloaded; the transferred bytes are gone. Offer to reopen.
            setEngine("restarted");
            return;
          }
          engineReadyRef.current = true;
          setEngine("ready");
          sendIfReady();
          return;
        case "save":
          queue.enqueue({ bytes: message.bytes, id: message.id });
          return;
        case "invalid-save":
          setSave({
            status: "error",
            error:
              message.reason === "bad-name"
                ? new Error("PdfCraft returned a file without a usable name. Nothing was saved.")
                : new PdfValidationError(message.reason),
          });
          return;
        case "dirty":
          setDirty(message.dirty);
          return;
        case "failed":
          setEngineError(message.error);
          return;
      }
    },
    [queue, sendIfReady],
  );

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    return listenToEngine(window, iframe, origin, onEngineMessage);
  }, [origin, onEngineMessage]);

  useEffect(() => {
    if (engine !== "starting") return;
    const timer = window.setTimeout(() => setEngine((e) => (e === "starting" ? "timeout" : e)), ENGINE_START_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [engine]);

  const saving = save.status === "saving";
  const savePending = save.status === "auth-paused";
  const requestClose = () => (dirty || savePending ? setConfirmClose(true) : onClose());
  const source = download.status === "ok" ? download.source : null;

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <Button icon={<ArrowLeftRegular />} onClick={requestClose} disabled={saving}>
          Back
        </Button>
        <Text weight="semibold" className={styles.title} title={item.name}>
          {item.name}
        </Text>
        {dirty && <Text size={200}>Unsaved changes</Text>}
      </div>

      <div className={styles.bars} aria-live="polite">
        {download.status === "error" && <ErrorBar error={download.error} onRetry={onReopen} />}
        {engine === "timeout" && (
          <MessageBar intent="warning" layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>PdfCraft did not start</MessageBarTitle>
              The PDF editor did not load. Your browser may lack WebGPU/WebGL2 support, or the download was interrupted.
            </MessageBarBody>
            <MessageBarActions>
              <Button onClick={onReopen}>Reload</Button>
            </MessageBarActions>
          </MessageBar>
        )}
        {engine === "restarted" && (
          <MessageBar intent="warning">
            <MessageBarBody>PdfCraft restarted and closed the document.</MessageBarBody>
            <MessageBarActions>
              <Button onClick={onReopen}>Reopen</Button>
            </MessageBarActions>
          </MessageBar>
        )}
        {engineError && (
          <MessageBar intent="error" layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>PdfCraft reported an error</MessageBarTitle>
              {engineError}
            </MessageBarBody>
          </MessageBar>
        )}
        {save.status === "auth-paused" && (
          <MessageBar intent="warning" layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>Signed copy not saved yet</MessageBarTitle>
              Sign in again to finish saving{save.queued > 1 ? ` ${save.queued} signed copies` : ""}. Nothing was
              uploaded yet and the signed document is kept.
            </MessageBarBody>
          </MessageBar>
        )}
        {save.status === "saving" && (
          <MessageBar intent="info" layout="multiline">
            <MessageBarBody>
              <MessageBarTitle>Saving a signed copy…</MessageBarTitle>
              {formatSize(save.sent)} of {formatSize(save.total)}
              {save.queued > 0 && ` (${save.queued} more queued)`}
              <ProgressBar value={save.total ? save.sent / save.total : undefined} />
            </MessageBarBody>
          </MessageBar>
        )}
        {save.status === "error" && <ErrorBar error={save.error} />}
        {save.status === "saved" && <SavedBars result={save.result} />}
        {download.status === "ok" && engine === "ready" && save.status === "idle" && (
          <MessageBar intent="info">
            <MessageBarBody>
              Sign with PdfCraft’s Fill &amp; Sign tools, then Save. The signed copy is uploaded next to the original as a
              new file; the original is never changed.
            </MessageBarBody>
          </MessageBar>
        )}
      </div>

      <div className={styles.frameWrap}>
        <iframe
          ref={iframeRef}
          className={styles.frame}
          src={engineUrl(origin)}
          title="PdfCraft PDF editor"
          allow="fullscreen; clipboard-read; clipboard-write"
          allowFullScreen
        />
        {(download.status === "loading" || engine === "starting") && (
          <div className={styles.overlay}>
            <Loading label={download.status === "loading" ? "Downloading the PDF…" : "Starting PdfCraft…"} />
          </div>
        )}
      </div>

      {source && (
        <Accordion collapsible>
          <AccordionItem value="details">
            <AccordionHeader size="small">Original file details</AccordionHeader>
            <AccordionPanel>
              <dl className={styles.details}>
                <dt>driveId</dt>
                <dd>{source.driveId}</dd>
                <dt>itemId</dt>
                <dd>{source.id}</dd>
                <dt>parentId</dt>
                <dd>{source.parentId}</dd>
                <dt>eTag</dt>
                <dd>{source.eTag}</dd>
                <dt>size</dt>
                <dd>{source.size}</dd>
                <dt>lastModifiedDateTime</dt>
                <dd>{source.lastModifiedDateTime}</dd>
              </dl>
            </AccordionPanel>
          </AccordionItem>
        </Accordion>
      )}

      <Dialog open={confirmClose} onOpenChange={(_, data) => setConfirmClose(data.open)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>Discard unsaved changes?</DialogTitle>
            <DialogContent>Your changes in PdfCraft have not been saved to a signed copy.</DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={() => setConfirmClose(false)}>
                Keep editing
              </Button>
              <Button appearance="primary" onClick={onClose}>
                Discard
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}

function SavedBars({ result }: { result: SaveResult }) {
  const { item, integrity } = result;
  return (
    <>
      <MessageBar intent="success" layout="multiline">
        <MessageBarBody>
          <MessageBarTitle>Saved</MessageBarTitle>
          Signed copy saved as{" "}
          <Link href={item.webUrl} target="_blank" rel="noopener noreferrer">
            {item.name}
          </Link>{" "}
          in the same folder.
        </MessageBarBody>
      </MessageBar>
      {!integrity.unchanged && (
        <MessageBar intent="error" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>
              {integrity.error ? "Could not verify the original file" : "THE ORIGINAL FILE CHANGED"}
            </MessageBarTitle>
            {integrity.error
              ? `The original could not be re-read after saving: ${integrity.error}`
              : `The original's ${integrity.changes
                  .map((c) => `${c.field} (${String(c.before)} → ${String(c.after)})`)
                  .join(", ")} changed while the signed copy was saved. Check the original file.`}
          </MessageBarBody>
        </MessageBar>
      )}
    </>
  );
}
