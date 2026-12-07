import {
  Button,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  Text,
  tokens,
} from "@fluentui/react-components";
import { DocumentPdfRegular, FolderRegular } from "@fluentui/react-icons";
import type { FolderEntry, PdfListItem } from "../graph";
import { describeError } from "./errors";

const useStyles = makeStyles({
  list: { display: "flex", flexDirection: "column", gap: "2px", margin: 0, padding: 0, listStyle: "none" },
  row: { justifyContent: "flex-start", width: "100%", textAlign: "start", minHeight: "40px" },
  rowText: { display: "flex", flexDirection: "column", alignItems: "flex-start", overflow: "hidden" },
  name: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" },
  meta: { color: tokens.colorNeutralForeground3 },
  center: { padding: "24px", display: "flex", justifyContent: "center" },
  empty: { padding: "16px 4px", color: tokens.colorNeutralForeground3 },
});

export function Loading({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <div className={styles.center}>
      <Spinner label={label} />
    </div>
  );
}

export function EmptyState({ text }: { text: string }) {
  const styles = useStyles();
  return (
    <Text as="p" className={styles.empty}>
      {text}
    </Text>
  );
}

export function ErrorBar({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { title, message } = describeError(error);
  return (
    <MessageBar intent="error" layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>{title}</MessageBarTitle>
        {message}
      </MessageBarBody>
      {onRetry && (
        <MessageBarActions>
          <Button onClick={onRetry}>Retry</Button>
        </MessageBarActions>
      )}
    </MessageBar>
  );
}

export function formatSize(bytes: number | undefined): string {
  if (bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

export function PdfList({ items, onOpen }: { items: PdfListItem[]; onOpen: (item: PdfListItem) => void }) {
  const styles = useStyles();
  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={`${item.driveId}/${item.itemId}`}>
          <Button
            appearance="subtle"
            className={styles.row}
            icon={<DocumentPdfRegular />}
            onClick={() => onOpen(item)}
          >
            <span className={styles.rowText}>
              <span className={styles.name}>{item.name}</span>
              <Text size={200} className={styles.meta}>
                {[formatSize(item.size), formatDate(item.lastModifiedDateTime)].filter(Boolean).join(" · ")}
              </Text>
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function FolderList({ folders, onOpen }: { folders: FolderEntry[]; onOpen: (folder: FolderEntry) => void }) {
  const styles = useStyles();
  return (
    <ul className={styles.list}>
      {folders.map((folder) => (
        <li key={`${folder.driveId}/${folder.itemId}`}>
          <Button appearance="subtle" className={styles.row} icon={<FolderRegular />} onClick={() => onOpen(folder)}>
            <span className={styles.name}>{folder.name}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
