import type { GraphClient } from "./client";
import { GraphError } from "./errors";
import type { FolderEntry, GraphPage, PdfListItem, RawDriveItem } from "./types";

const PDF_NAME = /\.pdf$/i;
const SEARCH_MAX_PAGES = 5;
const FOLDER_PAGE_SIZE = 200;
const FOLDER_MAX_PAGES = 100;
const FOLDER_SELECT = "id,name,size,file,folder,parentReference,eTag,lastModifiedDateTime,webUrl";

/**
 * Maps a listed item to the drive that holds it. Shared/recent items from
 * another drive carry the real location in remoteItem.
 */
export function toPdfListItem(item: RawDriveItem, fallbackDriveId?: string): PdfListItem | null {
  const target = item.remoteItem ?? item;
  if (target.folder || item.folder) return null;
  const name = item.name ?? target.name;
  if (!name || !PDF_NAME.test(name)) return null;
  const driveId = target.parentReference?.driveId ?? (item.remoteItem ? undefined : fallbackDriveId);
  if (!driveId || !target.id) return null;
  return {
    driveId,
    itemId: target.id,
    name,
    size: target.size ?? item.size,
    lastModifiedDateTime: target.lastModifiedDateTime ?? item.lastModifiedDateTime,
    webUrl: target.webUrl ?? item.webUrl,
  };
}

function collectPdfs(items: RawDriveItem[]): PdfListItem[] {
  const out: PdfListItem[] = [];
  for (const item of items) {
    const pdf = toPdfListItem(item);
    if (pdf) out.push(pdf);
  }
  return out;
}

export type RecentPdfsResult =
  | { status: "ok"; items: PdfListItem[] }
  | { status: "unavailable"; error: GraphError };

/** GET /me/drive/recent filtered to PDFs. A Graph failure means "hide Recent", not a fatal error. */
export async function loadRecentPdfs(client: GraphClient): Promise<RecentPdfsResult> {
  try {
    const page = await client.getJson<GraphPage<RawDriveItem>>("/me/drive/recent");
    return { status: "ok", items: collectPdfs(page.value ?? []) };
  } catch (error) {
    if (error instanceof GraphError) return { status: "unavailable", error };
    throw error;
  }
}

/** OData string literal inside the search(q='...') function, URL-encoded. */
export function searchPath(query: string): string {
  return `/me/drive/root/search(q='${encodeURIComponent(query.replace(/'/g, "''"))}')`;
}

/** GET /me/drive/root/search(q='{query}') filtered to PDFs. */
export async function searchPdfs(client: GraphClient, query: string): Promise<PdfListItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const results: PdfListItem[] = [];
  let next: string | undefined = searchPath(trimmed);
  for (let page = 0; next && page < SEARCH_MAX_PAGES; page++) {
    const body: GraphPage<RawDriveItem> = await client.getJson(next);
    results.push(...collectPdfs(body.value ?? []));
    next = body["@odata.nextLink"];
  }
  return results;
}

export interface ChannelFilesFolder {
  driveId: string;
  folderId: string;
  name: string;
  webUrl?: string;
}

/** GET /teams/{groupId}/channels/{channelId}/filesFolder. */
export async function getChannelFilesFolder(
  client: GraphClient,
  groupId: string,
  channelId: string,
): Promise<ChannelFilesFolder> {
  const item = await client.getJson<RawDriveItem>(
    `/teams/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}/filesFolder`,
  );
  const driveId = item.parentReference?.driveId;
  if (!driveId || !item.id) throw new Error("The channel Files folder response has no drive or folder id.");
  return { driveId, folderId: item.id, name: item.name ?? "Files", webUrl: item.webUrl };
}

export interface FolderPage {
  folders: FolderEntry[];
  pdfs: PdfListItem[];
  /** Number of children on this page before filtering (0 means the folder page is empty). */
  itemCount: number;
  nextLink: string | null;
}

export function folderChildrenPath(driveId: string, folderId: string): string {
  return (
    `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(folderId)}/children` +
    `?$select=${FOLDER_SELECT}&$top=${FOLDER_PAGE_SIZE}`
  );
}

/** One page of a folder's children: subfolders and PDF files only. Pass the previous nextLink to continue. */
export async function listFolderPage(
  client: GraphClient,
  driveId: string,
  folderId: string,
  nextLink?: string,
): Promise<FolderPage> {
  const body = await client.getJson<GraphPage<RawDriveItem>>(nextLink ?? folderChildrenPath(driveId, folderId));
  const folders: FolderEntry[] = [];
  const pdfs: PdfListItem[] = [];
  const items = body.value ?? [];
  for (const item of items) {
    if (item.folder) {
      folders.push({ driveId: item.parentReference?.driveId ?? driveId, itemId: item.id, name: item.name ?? item.id });
    } else if (item.file) {
      const pdf = toPdfListItem(item, driveId);
      if (pdf) pdfs.push(pdf);
    }
  }
  return { folders, pdfs, itemCount: items.length, nextLink: body["@odata.nextLink"] ?? null };
}

export interface FolderListing {
  folders: FolderEntry[];
  pdfs: PdfListItem[];
  totalItems: number;
  /** True when the page cap stopped the listing before the last page. */
  truncated: boolean;
}

/** All pages of a folder (up to 100 pages of 200 children). */
export async function listFolder(client: GraphClient, driveId: string, folderId: string): Promise<FolderListing> {
  const listing: FolderListing = { folders: [], pdfs: [], totalItems: 0, truncated: false };
  let nextLink: string | undefined;
  for (let page = 0; page < FOLDER_MAX_PAGES; page++) {
    const result = await listFolderPage(client, driveId, folderId, nextLink);
    listing.folders.push(...result.folders);
    listing.pdfs.push(...result.pdfs);
    listing.totalItems += result.itemCount;
    if (!result.nextLink) return listing;
    nextLink = result.nextLink;
  }
  listing.truncated = true;
  return listing;
}
