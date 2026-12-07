/** Fields of a Graph driveItem this app reads. */
export interface RawDriveItem {
  id: string;
  name?: string;
  size?: number;
  eTag?: string;
  lastModifiedDateTime?: string;
  webUrl?: string;
  file?: { mimeType?: string };
  folder?: { childCount?: number };
  parentReference?: { driveId?: string; id?: string };
  remoteItem?: RawDriveItem;
  "@microsoft.graph.downloadUrl"?: string;
}

export interface GraphPage<T> {
  value: T[];
  "@odata.nextLink"?: string;
}

/** A PDF the user can open, addressed by the drive that actually holds it. */
export interface PdfListItem {
  driveId: string;
  itemId: string;
  name: string;
  size?: number;
  lastModifiedDateTime?: string;
  webUrl?: string;
}

export interface FolderEntry {
  driveId: string;
  itemId: string;
  name: string;
}

/** Metadata of the opened original, recorded before download and re-checked after save. */
export interface SourceSnapshot {
  driveId: string;
  id: string;
  parentId: string;
  name: string;
  eTag: string;
  size: number;
  lastModifiedDateTime: string;
  webUrl?: string;
}

export type SourceField = "eTag" | "size" | "lastModifiedDateTime";

export interface SourceChange {
  field: SourceField;
  before: string | number;
  after: string | number | undefined;
}
