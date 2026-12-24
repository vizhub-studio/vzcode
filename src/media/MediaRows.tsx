import { useEffect, useRef, useState } from 'react';
import type {
  EditorMediaAdapter,
  MediaEntry,
  MediaPreview,
} from './types.js';

interface Props {
  adapter: EditorMediaAdapter;
  entry: MediaEntry;
  writable: boolean;
  replace(file: File, entry: MediaEntry): void;
}
export function MediaRow({
  adapter,
  entry,
  writable,
  replace,
}: Props) {
  const [action, setAction] = useState<
    'preview' | 'remove' | null
  >(null);
  const [error, setError] = useState('');
  const [preview, setPreview] =
    useState<MediaPreview>(null);
  const [removing, setRemoving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const removal = useRef<AbortController>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => removal.current?.abort(), []);
  useEffect(() => {
    if (!writable) removal.current?.abort();
  }, [writable]);
  useEffect(() => {
    if (!action) return;
    const el = dialog.current;
    el.showModal();
    setError('');
    if (action !== 'preview') return () => el.close();
    const ctrl = new AbortController();
    let handle: MediaPreview;
    void Promise.resolve()
      .then(() => adapter.preview(entry, ctrl.signal))
      .then((result) => {
        if (ctrl.signal.aborted) {
          result.dispose();
          return;
        }
        handle = result;
        setPreview(result);
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          setError('Preview unavailable.');
      });
    return () => {
      ctrl.abort();
      handle?.dispose();
      setPreview(null);
      el.close();
    };
  }, [action, adapter, entry.name, entry.version]);

  const remove = async () => {
    if (
      removal.current ||
      adapter.getSnapshot().state !== 'writable'
    )
      return;
    const ctrl = new AbortController();
    removal.current = ctrl;
    setRemoving(true);
    try {
      await adapter.remove(entry, ctrl.signal);
      if (!ctrl.signal.aborted) setAction(null);
    } catch {
      if (!ctrl.signal.aborted)
        setError(
          'Could not delete this version. Check access or reload the list.',
        );
    } finally {
      removal.current = null;
      setRemoving(false);
    }
  };
  return (
    <li className="vz-media-row">
      <button
        type="button"
        title={entry.reference}
        onClick={() => setAction('preview')}
      >
        {entry.name}
      </button>
      <small>
        {entry.mime} · {entry.bytes} B
      </small>
      <div>
        <input
          hidden
          ref={picker}
          type="file"
          accept="image/*,audio/*,video/*"
          aria-label={'Replacement for ' + entry.name}
          disabled={!writable}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file) replace(file, entry);
          }}
        />
        <button
          type="button"
          disabled={!writable}
          aria-label={'Replace ' + entry.name}
          onClick={() => picker.current?.click()}
        >
          Replace
        </button>
        <button
          type="button"
          disabled={!writable}
          aria-label={'Delete ' + entry.name}
          onClick={() => setAction('remove')}
        >
          Delete
        </button>
      </div>
      {action && (
        <dialog
          ref={dialog}
          aria-label={
            (action === 'preview'
              ? 'Preview '
              : 'Delete ') + entry.name
          }
          onCancel={() => setAction(null)}
        >
          <strong>{entry.name}</strong>
          {action === 'preview' ? (
            <>
              {preview &&
                (entry.mime.startsWith('image/') ? (
                  <img alt={entry.name} src={preview.url} />
                ) : entry.mime.startsWith('video/') ? (
                  <video controls src={preview.url} />
                ) : entry.mime.startsWith('audio/') ? (
                  <audio controls src={preview.url} />
                ) : (
                  <p>No inline preview for this type.</p>
                ))}
              {!preview && !error && (
                <p role="status">Loading preview…</p>
              )}
              <p>
                Reference: <code>{entry.reference}</code>
              </p>
            </>
          ) : (
            <>
              <p>Delete this version of the media file?</p>
              <button
                type="button"
                disabled={!writable || removing}
                onClick={remove}
              >
                Confirm delete
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button
            type="button"
            onClick={() => setAction(null)}
          >
            Close
          </button>
        </dialog>
      )}
    </li>
  );
}
