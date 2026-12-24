import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type {
  EditorMediaAdapter,
  MediaEntry,
  MediaSnapshot,
} from './types.js';
import {
  importFile,
  type FileInput,
  type WriteSource,
} from './importFile.js';
import { readDrop } from './droppedFiles.js';
import { MediaRow } from './MediaRows.js';

const standalone: MediaSnapshot = {
  state: 'writable',
  entries: [],
};
const getStandalone = () => standalone;
const noopSubscribe = () => () => {};
interface Job {
  id: number;
  path: string;
  status: 'uploading' | 'failed' | 'done';
  progress?: number;
  message?: string;
  retry?: () => void;
}

export interface FileImportsProps {
  adapter?: EditorMediaAdapter;
  sourceNames: readonly string[];
  createFile: WriteSource;
  children?: ReactNode;
}
const keys = new WeakMap<EditorMediaAdapter, number>();
let key = 0;
export function FileImports(props: FileImportsProps) {
  // Switching scope clears retained Files, outstanding reads and preview URLs.
  const adapter = props.adapter;
  if (adapter && !keys.has(adapter))
    keys.set(adapter, ++key);
  return (
    <Imports
      key={adapter ? keys.get(adapter) : 0}
      {...props}
    />
  );
}
function Imports({
  adapter,
  sourceNames,
  createFile,
  children,
}: FileImportsProps) {
  const snapshot = useSyncExternalStore(
    adapter ? (cb) => adapter.subscribe(cb) : noopSubscribe,
    adapter ? () => adapter.getSnapshot() : getStandalone,
    adapter ? () => adapter.getSnapshot() : getStandalone,
  );
  const live = useRef(true);
  const sources = useRef(sourceNames);
  sources.current = sourceNames;
  const jobs = useRef(new Map<number, AbortController>());
  const paths = useRef(new Set<string>());
  const next = useRef(0);
  const [queue, setQueue] = useState<Job[]>([]);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const writable = snapshot.state === 'writable';
  useLayoutEffect(() => {
    live.current = true;
    const activeJobs = jobs.current;
    return () => {
      live.current = false;
      activeJobs.forEach((c) => c.abort());
    };
  }, []);
  useEffect(() => {
    if (!writable) jobs.current.forEach((c) => c.abort());
  }, [writable]);
  const update = (id: number, patch: Partial<Job>) => {
    if (live.current)
      setQueue((q) =>
        q.map((j) =>
          j.id === id ? { ...j, ...patch } : j,
        ),
      );
  };
  const forget = (id: number) =>
    setQueue((q) => q.filter((j) => j.id !== id));
  const fail = (message: string) => {
    if (live.current) {
      const id = ++next.current;
      setQueue((q) => [
        ...q,
        { id, path: '', status: 'failed', message },
      ]);
    }
  };
  const start = async (
    input: FileInput,
    replace?: MediaEntry,
  ) => {
    if (!live.current) return;
    const path = input.path;
    if (paths.current.has(path)) {
      fail('Already processing ' + path);
      return;
    }
    paths.current.add(path);
    const id = ++next.current;
    const ctrl = new AbortController();
    jobs.current.set(id, ctrl);
    setQueue((q) => [
      ...q,
      { id, path, status: 'uploading' },
    ]);
    try {
      await importFile(
        input,
        adapter,
        {
          signal: ctrl.signal,
          onProgress: (f) =>
            update(id, {
              progress: Math.min(1, Math.max(0, f)),
            }),
        },
        () => sources.current,
        createFile,
        replace,
      );
      ctrl.signal.throwIfAborted();
      update(id, { status: 'done' });
    } catch (e) {
      update(id, {
        status: 'failed',
        message: ctrl.signal.aborted
          ? 'Cancelled.'
          : e instanceof Error
            ? e.message
            : 'Import failed.',
        retry: () => {
          forget(id);
          void start(input, replace);
        },
      });
    } finally {
      jobs.current.delete(id);
      paths.current.delete(path);
    }
  };
  return (
    <div
      className={
        'vz-file-imports' + (over ? ' drag-over' : '')
      }
      onDragEnter={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        if (
          !e.currentTarget.contains(e.relatedTarget as Node)
        )
          setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        readDrop(
          e.dataTransfer,
          (i) => void start(i),
          fail,
        );
      }}
    >
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        disabled={!writable}
        aria-label="Files to upload"
        onChange={(e) => {
          const files = Array.from(
            e.currentTarget.files || [],
          );
          e.currentTarget.value = '';
          files.forEach(
            (file) =>
              void start({
                file,
                path: file.webkitRelativePath || file.name,
              }),
          );
        }}
      />
      <button
        type="button"
        disabled={!writable}
        onClick={() => picker.current?.click()}
      >
        Upload files
      </button>
      {!writable && (
        <p role="status">
          {snapshot.reason || 'Uploading is unavailable.'}
        </p>
      )}
      {over && <p role="status">Drop files here</p>}
      {children}
      {!children &&
        !snapshot.entries.length &&
        writable && (
          <p className="vz-upload-hint">
            Drop files or folders here.
          </p>
        )}
      {adapter &&
        snapshot.entries.length > 0 &&
        snapshot.state !== 'disabled' && (
          <ul
            className="vz-media-rows"
            aria-label="Media files"
          >
            {snapshot.entries.map((entry) => (
              <MediaRow
                key={entry.name + ':' + entry.version}
                adapter={adapter}
                entry={entry}
                writable={writable}
                replace={(file, e) =>
                  void start({ file, path: e.name }, e)
                }
              />
            ))}
          </ul>
        )}
      {queue.map((j) => (
        <div key={j.id} className="vz-file-outcome">
          <span
            role={
              j.status === 'failed' ? 'alert' : 'status'
            }
          >
            {j.path}{' '}
            {j.status === 'failed'
              ? j.message
              : j.status === 'done'
                ? 'Imported'
                : 'Importing…'}
          </span>
          {j.status === 'uploading' && (
            <>
              <progress
                aria-label={'Progress for ' + j.path}
                value={j.progress}
                max={1}
              />
              <button
                type="button"
                onClick={() =>
                  jobs.current.get(j.id)?.abort()
                }
              >
                Cancel
              </button>
            </>
          )}
          {j.retry && (
            <button
              type="button"
              disabled={!writable}
              onClick={j.retry}
            >
              Retry
            </button>
          )}
          {j.status !== 'uploading' && (
            <button
              type="button"
              onClick={() => forget(j.id)}
            >
              Dismiss
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
