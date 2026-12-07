// @vitest-environment node
import { describe, expect, it } from "vitest";
import { getChannelFilesFolder, listFolder, listFolderPage, loadRecentPdfs, searchPdfs } from "./browse";
import { GRAPH_BASE_URL } from "./client";
import { fakeGraph, graphErrorResponse, jsonResponse } from "./testing";

describe("loadRecentPdfs", () => {
  it("keeps .pdf files only and addresses remote items by their own drive", async () => {
    const graph = fakeGraph(() =>
      jsonResponse({
        value: [
          { id: "local-1", name: "Local.PDF", size: 10, file: {}, parentReference: { driveId: "me-drive" } },
          {
            id: "shortcut-1",
            name: "Shared.pdf",
            remoteItem: { id: "remote-1", size: 20, file: {}, parentReference: { driveId: "team-drive", id: "p" } },
          },
          { id: "doc-1", name: "notes.docx", file: {}, parentReference: { driveId: "me-drive" } },
          { id: "folder-1", name: "folder.pdf", folder: {}, parentReference: { driveId: "me-drive" } },
          { id: "orphan", name: "Orphan.pdf", remoteItem: { id: "r2", file: {} } },
        ],
      }),
    );
    const result = await loadRecentPdfs(graph.client);
    expect(graph.calls[0]?.url).toBe(`${GRAPH_BASE_URL}/me/drive/recent`);
    expect(result).toEqual({
      status: "ok",
      items: [
        { driveId: "me-drive", itemId: "local-1", name: "Local.PDF", size: 10 },
        { driveId: "team-drive", itemId: "remote-1", name: "Shared.pdf", size: 20 },
      ],
    });
  });

  it("reports the list as unavailable when the endpoint fails or is retired", async () => {
    const graph = fakeGraph(() => graphErrorResponse(410, "gone"));
    const result = await loadRecentPdfs(graph.client);
    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") expect(result.error.status).toBe(410);
  });
});

describe("searchPdfs", () => {
  it("URL-encodes the query inside the OData literal and filters to PDFs", async () => {
    const graph = fakeGraph(() =>
      jsonResponse({
        value: [
          { id: "1", name: "Q1 draft.pdf", file: {}, parentReference: { driveId: "d" } },
          { id: "2", name: "Q1 draft.xlsx", file: {}, parentReference: { driveId: "d" } },
        ],
      }),
    );
    const items = await searchPdfs(graph.client, "  Q1 'draft' & #2 ");
    expect(graph.calls[0]?.url).toBe(`${GRAPH_BASE_URL}/me/drive/root/search(q='Q1%20''draft''%20%26%20%232')`);
    expect(items.map((i) => i.itemId)).toEqual(["1"]);
  });

  it("follows nextLink pages", async () => {
    const graph = fakeGraph((call) =>
      call.url.includes("skiptoken")
        ? jsonResponse({ value: [{ id: "2", name: "b.pdf", file: {}, parentReference: { driveId: "d" } }] })
        : jsonResponse({
            value: [{ id: "1", name: "a.pdf", file: {}, parentReference: { driveId: "d" } }],
            "@odata.nextLink": `${GRAPH_BASE_URL}/me/drive/root/search(q='a')?$skiptoken=x`,
          }),
    );
    expect((await searchPdfs(graph.client, "a")).map((i) => i.itemId)).toEqual(["1", "2"]);
  });

  it("does not call Graph for an empty query", async () => {
    const graph = fakeGraph(() => jsonResponse({ value: [] }));
    expect(await searchPdfs(graph.client, "   ")).toEqual([]);
    expect(graph.calls).toHaveLength(0);
  });
});

describe("channel files", () => {
  it("resolves the channel filesFolder to drive and folder ids", async () => {
    const graph = fakeGraph(() =>
      jsonResponse({ id: "folder-9", name: "General", webUrl: "https://x/General", parentReference: { driveId: "lib-1" } }),
    );
    const folder = await getChannelFilesFolder(graph.client, "group-1", "19:abc@thread.tacv2");
    expect(graph.calls[0]?.url).toBe(`${GRAPH_BASE_URL}/teams/group-1/channels/19%3Aabc%40thread.tacv2/filesFolder`);
    expect(folder).toEqual({ driveId: "lib-1", folderId: "folder-9", name: "General", webUrl: "https://x/General" });
  });

  it("lists folders and PDFs page by page with $select", async () => {
    const next = `${GRAPH_BASE_URL}/drives/lib-1/items/folder-9/children?$skiptoken=page2`;
    const graph = fakeGraph((call) =>
      call.url === next
        ? jsonResponse({
            value: [{ id: "f2", name: "B.Pdf", file: {}, size: 5, parentReference: { driveId: "lib-1", id: "folder-9" } }],
          })
        : jsonResponse({
            value: [
              { id: "sub", name: "Contracts", folder: { childCount: 3 }, parentReference: { driveId: "lib-1" } },
              { id: "f1", name: "a.pdf", file: {}, size: 4, parentReference: { driveId: "lib-1", id: "folder-9" } },
              { id: "x1", name: "sheet.xlsx", file: {}, parentReference: { driveId: "lib-1" } },
            ],
            "@odata.nextLink": next,
          }),
    );
    const first = await listFolderPage(graph.client, "lib-1", "folder-9");
    const url = new URL(graph.calls[0]?.url ?? "");
    expect(url.pathname).toBe("/v1.0/drives/lib-1/items/folder-9/children");
    expect(url.searchParams.get("$select")?.split(",")).toEqual(
      expect.arrayContaining(["id", "name", "size", "file", "folder", "parentReference", "eTag", "lastModifiedDateTime"]),
    );
    expect(first.folders).toEqual([{ driveId: "lib-1", itemId: "sub", name: "Contracts" }]);
    expect(first.pdfs.map((p) => p.itemId)).toEqual(["f1"]);
    expect(first.itemCount).toBe(3);
    expect(first.nextLink).toBe(next);

    const all = await listFolder(graph.client, "lib-1", "folder-9");
    expect(all.pdfs.map((p) => p.name)).toEqual(["a.pdf", "B.Pdf"]);
    expect(all.totalItems).toBe(4);
    expect(all.truncated).toBe(false);
  });

  it("reports an empty folder", async () => {
    const graph = fakeGraph(() => jsonResponse({ value: [] }));
    expect(await listFolder(graph.client, "d", "f")).toEqual({ folders: [], pdfs: [], totalItems: 0, truncated: false });
  });
});
