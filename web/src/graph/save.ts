import { MAX_FILE_NAME_LENGTH, assertPdfBytes } from "../pdf-safety";
import type { GraphClient } from "./client";
import { GraphError, describeGraphError, graphErrorFromResponse } from "./errors";
import { MAX_NAME_ATTEMPTS, signedFileName } from "./naming";
import { diffSourceState, itemPath } from "./open";
import type { RawDriveItem, SourceChange, SourceSnapshot } from "./types";

/** 16 × 320 KiB: upload chunks must be multiples of 320 KiB. */
export const UPLOAD_CHUNK_BYTES = 5 * 1024 * 1024;

export class SaveNameExhaustedError extends Error {
  constructor(sourceName: string) {
    super(
      `Could not save: "${signedFileName(sourceName, 1)}" through "${signedFileName(sourceName, MAX_NAME_ATTEMPTS)}" all exist in this folder.`,
    );
    this.name = "SaveNameExhaustedError";
  }
}

/** The next "_signed" name would pass the 255-character file name limit. */
export class SaveNameTooLongError extends Error {
  readonly fileName: string;
  constructor(fileName: string) {
    super(
      `Could not save: the new file name would be ${fileName.length} characters, over the ${MAX_FILE_NAME_LENGTH}-character limit. Give the original a shorter name and try again.`,
    );
    this.name = "SaveNameTooLongError";
    this.fileName = fileName;
  }
}

export interface SavedItem {
  id: string;
  name: string;
  webUrl: string;
  size?: number;
}

export interface IntegrityReport {
  /** True only when the source was re-read and eTag, size and lastModifiedDateTime all match. */
  unchanged: boolean;
  changes: SourceChange[];
  /** Set when the source could not be re-read after the upload. */
  error?: string;
}

export interface SaveResult {
  item: SavedItem;
  /** 1 for "_signed.pdf", n for "_signed-n.pdf". */
  attempts: number;
  integrity: IntegrityReport;
}

export interface SaveOptions {
  onProgress?: (sentBytes: number, totalBytes: number) => void;
}

/**
 * createUploadSession path in the source's parent folder. Addressed by the
 * parent id and the new name; the source item id never appears in it.
 */
export function uploadSessionPath(source: SourceSnapshot, name: string): string {
  return `${itemPath(source.driveId, source.parentId)}:/${encodeURIComponent(name)}:/createUploadSession`;
}

type ChunkOutcome = { kind: "done"; item: SavedItem } | { kind: "conflict" };

async function uploadChunks(
  client: GraphClient,
  uploadUrl: string,
  bytes: ArrayBuffer,
  onProgress: SaveOptions["onProgress"],
): Promise<ChunkOutcome> {
  // Discards the session (a pre-authenticated URL, never the source) so no partial upload lingers.
  const cancel = () => client.sendUnauthenticated(uploadUrl, { method: "DELETE" }).catch(() => undefined);
  const view = new Uint8Array(bytes);
  const total = view.byteLength;
  let offset = 0;
  try {
    while (offset < total) {
      const end = Math.min(offset + UPLOAD_CHUNK_BYTES, total);
      // Pre-authenticated URL: sendUnauthenticated never attaches Authorization.
      const response = await client.sendUnauthenticated(uploadUrl, {
        method: "PUT",
        headers: { "Content-Range": `bytes ${offset}-${end - 1}/${total}` },
        body: view.subarray(offset, end),
      });
      if (response.status === 200 || response.status === 201) {
        onProgress?.(total, total);
        const item = (await response.json()) as RawDriveItem;
        if (!item.id || !item.name || !item.webUrl) throw new Error("The upload finished but Graph returned no file details.");
        return { kind: "done", item: { id: item.id, name: item.name, webUrl: item.webUrl, size: item.size } };
      }
      if (response.status === 202) {
        onProgress?.(end, total);
        offset = end;
        continue;
      }
      if (response.status === 409) {
        await cancel();
        return { kind: "conflict" };
      }
      throw await graphErrorFromResponse(response);
    }
    throw new Error("The upload session never confirmed the file.");
  } catch (error) {
    await cancel();
    throw error;
  }
}

/** GET the source again and compare it with the snapshot taken at open time. Loud on mismatch. */
export async function verifySourceUnchanged(client: GraphClient, source: SourceSnapshot): Promise<IntegrityReport> {
  let changes: SourceChange[];
  try {
    changes = await diffSourceState(client, source);
  } catch (error) {
    const report: IntegrityReport = { unchanged: false, changes: [], error: describeGraphError(error) };
    console.error("[teams-pdfcraft] Could not re-read the original after saving; its integrity is unverified.", {
      driveId: source.driveId,
      itemId: source.id,
      error: report.error,
    });
    return report;
  }
  if (changes.length > 0) {
    console.error("[teams-pdfcraft] THE ORIGINAL FILE CHANGED DURING SAVE.", {
      driveId: source.driveId,
      itemId: source.id,
      name: source.name,
      changes,
    });
  }
  return { unchanged: changes.length === 0, changes };
}

/**
 * Uploads the PdfCraft output as a new file next to the source:
 * "{base}_signed.pdf", then "-2" ... "-50" on 409, with conflictBehavior "fail".
 * Only POSTs createUploadSession on the parent folder and PUTs to the upload URL;
 * the source item is only ever read.
 */
export async function saveSignedCopy(
  client: GraphClient,
  source: SourceSnapshot,
  bytes: ArrayBuffer,
  options: SaveOptions = {},
): Promise<SaveResult> {
  assertPdfBytes(bytes);
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
    const name = signedFileName(source.name, attempt);
    // Later attempts only get longer, so stop at the first name over the limit.
    if (name.length > MAX_FILE_NAME_LENGTH) throw new SaveNameTooLongError(name);
    let session: { uploadUrl?: string };
    try {
      session = await client.postJson(uploadSessionPath(source, name), {
        item: { "@microsoft.graph.conflictBehavior": "fail" },
      });
    } catch (error) {
      if (error instanceof GraphError && error.status === 409) continue;
      throw error;
    }
    if (!session.uploadUrl) throw new Error("Graph did not return an upload URL.");
    const outcome = await uploadChunks(client, session.uploadUrl, bytes, options.onProgress);
    if (outcome.kind === "conflict") continue;
    const integrity = await verifySourceUnchanged(client, source);
    return { item: outcome.item, attempts: attempt, integrity };
  }
  throw new SaveNameExhaustedError(source.name);
}
