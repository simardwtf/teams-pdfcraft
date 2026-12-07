import { useCallback, useEffect, useState } from "react";
import { Button, Input, makeStyles, Subtitle2 } from "@fluentui/react-components";
import { SearchRegular } from "@fluentui/react-icons";
import { loadRecentPdfs, searchPdfs, type PdfListItem } from "../graph";
import { EmptyState, ErrorBar, Loading, PdfList } from "./common";
import { useSession } from "./session";

const useStyles = makeStyles({
  root: { display: "flex", flexDirection: "column", gap: "16px" },
  search: { display: "flex", gap: "8px" },
  grow: { flexGrow: 1 },
});

type Recent =
  | { status: "loading" }
  | { status: "ok"; items: PdfListItem[] }
  | { status: "hidden" }
  | { status: "error"; error: unknown };

type Search =
  | { status: "idle" }
  | { status: "loading"; query: string }
  | { status: "ok"; query: string; items: PdfListItem[] }
  | { status: "error"; query: string; error: unknown };

/** Personal mode: recent PDFs (hidden if Graph's recent endpoint fails) and OneDrive search. */
export function PersonalBrowser({ onOpen }: { onOpen: (item: PdfListItem) => void }) {
  const styles = useStyles();
  const { client, handleAuthError } = useSession();
  const [recent, setRecent] = useState<Recent>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({ status: "idle" });

  const loadRecent = useCallback(() => {
    let live = true;
    setRecent({ status: "loading" });
    loadRecentPdfs(client).then(
      (result) => {
        if (!live) return;
        if (result.status === "ok") {
          setRecent({ status: "ok", items: result.items });
        } else {
          console.warn(`Recent files unavailable (HTTP ${result.error.status}); showing search only.`);
          setRecent({ status: "hidden" });
        }
      },
      (error: unknown) => {
        if (live && !handleAuthError(error)) setRecent({ status: "error", error });
      },
    );
    return () => {
      live = false;
    };
  }, [client, handleAuthError]);

  useEffect(loadRecent, [loadRecent]);

  const runSearch = (event: { preventDefault(): void }) => {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearch({ status: "loading", query: q });
    searchPdfs(client, q).then(
      (items) => setSearch((s) => (s.status === "loading" && s.query === q ? { status: "ok", query: q, items } : s)),
      (error: unknown) => {
        if (!handleAuthError(error)) setSearch({ status: "error", query: q, error });
      },
    );
  };

  return (
    <div className={styles.root}>
      <form className={styles.search} onSubmit={runSearch} role="search">
        <Input
          className={styles.grow}
          contentBefore={<SearchRegular />}
          placeholder="Search your OneDrive for PDFs"
          aria-label="Search your OneDrive for PDFs"
          value={query}
          onChange={(_, data) => setQuery(data.value)}
        />
        <Button type="submit" appearance="primary" disabled={!query.trim()}>
          Search
        </Button>
      </form>

      {search.status !== "idle" && (
        <section aria-label="Search results">
          <Subtitle2 as="h2">Results for “{search.query}”</Subtitle2>
          {search.status === "loading" && <Loading label="Searching…" />}
          {search.status === "error" && <ErrorBar error={search.error} />}
          {search.status === "ok" &&
            (search.items.length ? (
              <PdfList items={search.items} onOpen={onOpen} />
            ) : (
              <EmptyState text="No PDFs found." />
            ))}
        </section>
      )}

      {recent.status !== "hidden" && (
        <section aria-label="Recent PDFs">
          <Subtitle2 as="h2">Recent PDFs</Subtitle2>
          {recent.status === "loading" && <Loading label="Loading recent files…" />}
          {recent.status === "error" && <ErrorBar error={recent.error} onRetry={loadRecent} />}
          {recent.status === "ok" &&
            (recent.items.length ? (
              <PdfList items={recent.items} onOpen={onOpen} />
            ) : (
              <EmptyState text="No recent PDFs. Use search to find one." />
            ))}
        </section>
      )}
    </div>
  );
}
