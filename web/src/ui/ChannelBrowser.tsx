import { useCallback, useEffect, useState } from "react";
import {
  Breadcrumb,
  BreadcrumbButton,
  BreadcrumbDivider,
  BreadcrumbItem,
  Button,
  makeStyles,
} from "@fluentui/react-components";
import { getChannelFilesFolder, listFolderPage, type FolderEntry, type PdfListItem } from "../graph";
import { EmptyState, ErrorBar, FolderList, Loading, PdfList } from "./common";
import { useSession } from "./session";

const useStyles = makeStyles({
  root: { display: "flex", flexDirection: "column", gap: "12px" },
});

interface Listing {
  folders: FolderEntry[];
  pdfs: PdfListItem[];
  itemCount: number;
  nextLink: string | null;
}

type View =
  | { status: "loading" }
  | { status: "ok"; listing: Listing; loadingMore: boolean; moreError?: unknown }
  | { status: "error"; error: unknown };

/** Channel mode: the channel's Files folder and its subfolders, PDFs only. No search in v1. */
export function ChannelBrowser({
  groupId,
  channelId,
  onOpen,
}: {
  groupId: string;
  channelId: string;
  onOpen: (item: PdfListItem) => void;
}) {
  const styles = useStyles();
  const { client, handleAuthError } = useSession();
  const [path, setPath] = useState<FolderEntry[]>([]);
  const [rootError, setRootError] = useState<unknown>(null);
  const [view, setView] = useState<View>({ status: "loading" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setRootError(null);
    getChannelFilesFolder(client, groupId, channelId).then(
      (root) => {
        if (live) setPath([{ driveId: root.driveId, itemId: root.folderId, name: root.name }]);
      },
      (error: unknown) => {
        if (live && !handleAuthError(error)) setRootError(error);
      },
    );
    return () => {
      live = false;
    };
  }, [client, groupId, channelId, handleAuthError, reload]);

  const current = path.at(-1);

  useEffect(() => {
    if (!current) return;
    let live = true;
    setView({ status: "loading" });
    listFolderPage(client, current.driveId, current.itemId).then(
      (page) => {
        if (live) setView({ status: "ok", listing: page, loadingMore: false });
      },
      (error: unknown) => {
        if (live && !handleAuthError(error)) setView({ status: "error", error });
      },
    );
    return () => {
      live = false;
    };
  }, [client, current, handleAuthError, reload]);

  const loadMore = useCallback(() => {
    if (!current || view.status !== "ok" || !view.listing.nextLink || view.loadingMore) return;
    const { listing } = view;
    const folder = current;
    setView({ status: "ok", listing, loadingMore: true });
    listFolderPage(client, folder.driveId, folder.itemId, listing.nextLink ?? undefined).then(
      (page) =>
        setView((v) =>
          v.status === "ok" && path.at(-1) === folder
            ? {
                status: "ok",
                loadingMore: false,
                listing: {
                  folders: [...v.listing.folders, ...page.folders],
                  pdfs: [...v.listing.pdfs, ...page.pdfs],
                  itemCount: v.listing.itemCount + page.itemCount,
                  nextLink: page.nextLink,
                },
              }
            : v,
        ),
      (error: unknown) => {
        if (!handleAuthError(error)) setView({ status: "ok", listing, loadingMore: false, moreError: error });
      },
    );
  }, [client, current, handleAuthError, path, view]);

  if (rootError) return <ErrorBar error={rootError} onRetry={() => setReload((n) => n + 1)} />;
  if (!current) return <Loading label="Opening the channel's Files folder…" />;

  return (
    <div className={styles.root}>
      <Breadcrumb aria-label="Folder path">
        {path.map((folder, index) => (
          <BreadcrumbItem key={`${folder.driveId}/${folder.itemId}`}>
            {index > 0 && <BreadcrumbDivider />}
            <BreadcrumbButton current={index === path.length - 1} onClick={() => setPath(path.slice(0, index + 1))}>
              {folder.name}
            </BreadcrumbButton>
          </BreadcrumbItem>
        ))}
      </Breadcrumb>

      {view.status === "loading" && <Loading label="Loading folder…" />}
      {view.status === "error" && <ErrorBar error={view.error} onRetry={() => setReload((n) => n + 1)} />}
      {view.status === "ok" && (
        <>
          {view.listing.itemCount === 0 && !view.listing.nextLink && <EmptyState text="This folder is empty." />}
          {view.listing.itemCount > 0 && view.listing.folders.length === 0 && view.listing.pdfs.length === 0 && (
            <EmptyState text="No PDFs in this folder." />
          )}
          <FolderList folders={view.listing.folders} onOpen={(folder) => setPath([...path, folder])} />
          <PdfList items={view.listing.pdfs} onOpen={onOpen} />
          {view.listing.folders.length > 0 && view.listing.pdfs.length === 0 && !view.listing.nextLink && (
            <EmptyState text="No PDFs here. Open a subfolder." />
          )}
          {view.moreError !== undefined && <ErrorBar error={view.moreError} onRetry={loadMore} />}
          {view.listing.nextLink && (
            <Button onClick={loadMore} disabled={view.loadingMore}>
              {view.loadingMore ? "Loading…" : "Load more"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
