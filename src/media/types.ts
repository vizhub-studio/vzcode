/** Metadata safe for a scoped file list. Never put signed URLs or storage keys here. */
export interface MediaEntry {
  readonly name: string;
  readonly mime: string;
  readonly bytes: number;
  readonly version: string;
  readonly reference: string;
}

export interface MediaSnapshot {
  readonly state: 'writable' | 'read-only' | 'disabled';
  readonly reason?: string;
  readonly entries: readonly MediaEntry[];
}

export interface MediaTransfer {
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
}

export interface MediaPreview {
  readonly url: string;
  dispose(): void;
}

/** Bind one instance to one viz and authorization scope. Methods must enforce
 * permissions server-side. getSnapshot must return the same immutable object
 * until data/permissions change; notify subscribers on local AND remote changes.
 * upload must atomically create only, never upsert; replace/remove must compare
 * the supplied version. The host may reject a logical path but must not flatten
 * it silently. Never return storage keys as filenames or references. */
export interface EditorMediaAdapter {
  getSnapshot(): MediaSnapshot;
  subscribe(listener: () => void): () => void;
  upload(
    path: string,
    file: File,
    transfer: MediaTransfer,
  ): Promise<MediaEntry>;
  replace(
    entry: MediaEntry,
    file: File,
    transfer: MediaTransfer,
  ): Promise<MediaEntry>;
  remove(
    entry: MediaEntry,
    signal: AbortSignal,
  ): Promise<void>;
  preview(
    entry: MediaEntry,
    signal: AbortSignal,
  ): Promise<MediaPreview>;
}
