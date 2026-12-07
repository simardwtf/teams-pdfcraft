import { MAX_PDF_BYTES, PdfValidationError, assertPdfBytes } from "../pdf-safety";
import type { GraphClient } from "./client";
import { graphErrorFromResponse } from "./errors";
import type { RawDriveItem, SourceChange, SourceSnapshot } from "./types";

const DOWNLOAD_URL = "@microsoft.graph.downloadUrl";
const SOURCE_SELECT = `id,name,size,file,parentReference,eTag,lastModifiedDateTime,webUrl,${DOWNLOAD_URL}`;
const STATE_SELECT = "id,eTag,size,lastModifiedDateTime";

export function itemPath(driveId: string, itemId: string): string {
  return `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`;
}

function toSnapshot(item: RawDriveItem, driveId: string): SourceSnapshot {
  if (!item.file) throw new Error("This item is not a file.");
  const parentId = item.parentReference?.id;
  if (!item.id || !item.name || !parentId || !item.eTag || typeof item.size !== "number" || !item.lastModifiedDateTime) {
    throw new Error("Microsoft Graph returned incomplete metadata for this file.");
  }
  return {
    driveId: item.parentReference?.driveId ?? driveId,
    id: item.id,
    parentId,
    name: item.name,
    eTag: item.eTag,
    size: item.size,
    lastModifiedDateTime: item.lastModifiedDateTime,
    webUrl: item.webUrl,
  };
}

/** GET the item's metadata and record what the save step needs and re-checks. */
export async function getSourceSnapshot(client: GraphClient, driveId: string, itemId: string): Promise<SourceSnapshot> {
  return toSnapshot(await client.getJson<RawDriveItem>(`${itemPath(driveId, itemId)}?$select=${SOURCE_SELECT}`), driveId);
}

/** GET the source's current eTag, size and lastModifiedDateTime and list what differs from the snapshot. */
export async function diffSourceState(client: GraphClient, source: SourceSnapshot): Promise<SourceChange[]> {
  const current = await client.getJson<RawDriveItem>(`${itemPath(source.driveId, source.id)}?$select=${STATE_SELECT}`);
  const changes: SourceChange[] = [];
  if (current.eTag !== source.eTag) changes.push({ field: "eTag", before: source.eTag, after: current.eTag });
  if (current.size !== source.size) changes.push({ field: "size", before: source.size, after: current.size });
  if (current.lastModifiedDateTime !== source.lastModifiedDateTime) {
    changes.push({ field: "lastModifiedDateTime", before: source.lastModifiedDateTime, after: current.lastModifiedDateTime });
  }
  return changes;
}

/** The file was modified between reading its metadata and finishing the download. */
export class SourceChangedWhileOpeningError extends Error {
  readonly changes: SourceChange[];
  constructor(changes: SourceChange[]) {
    super("The file changed while it was being opened. Open it again.");
    this.name = "SourceChangedWhileOpeningError";
    this.changes = changes;
  }
}

/** Reads a response body into one ArrayBuffer, stopping as soon as it passes maxBytes. */
export async function readBodyCapped(response: Response, maxBytes: number): Promise<ArrayBuffer> {
  const declared = Number(response.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new PdfValidationError("too-large");
  }
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) throw new PdfValidationError("too-large");
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new PdfValidationError("too-large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

export interface OpenedPdf {
  source: SourceSnapshot;
  bytes: ArrayBuffer;
}

/**
 * Records the source metadata, downloads the bytes, then re-reads the metadata
 * so the snapshot is known to describe the downloaded version.
 *
 * The bytes come from @microsoft.graph.downloadUrl (pre-authenticated, fetched
 * without Authorization), not /content: /content answers with a 302 redirect,
 * which browsers refuse after the CORS preflight an Authorization header causes.
 *
 * Throws PdfValidationError ("too-large" before or during download,
 * "not-pdf"/"empty" after), SourceChangedWhileOpeningError, or GraphError.
 */
export async function openSourcePdf(client: GraphClient, driveId: string, itemId: string): Promise<OpenedPdf> {
  const item = await client.getJson<RawDriveItem>(`${itemPath(driveId, itemId)}?$select=${SOURCE_SELECT}`);
  const source = toSnapshot(item, driveId);
  if (source.size > MAX_PDF_BYTES) throw new PdfValidationError("too-large");
  const downloadUrl = item[DOWNLOAD_URL];
  if (!downloadUrl) throw new Error("Microsoft Graph returned no download URL for this file.");
  const response = await client.sendUnauthenticated(downloadUrl, { method: "GET" });
  if (!response.ok) throw await graphErrorFromResponse(response);
  const bytes = await readBodyCapped(response, MAX_PDF_BYTES);
  assertPdfBytes(bytes);
  const changes = await diffSourceState(client, source);
  if (changes.length > 0) throw new SourceChangedWhileOpeningError(changes);
  return { source, bytes };
}
