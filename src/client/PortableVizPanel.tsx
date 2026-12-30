import { useContext, useRef, useState } from 'react';
import { build } from '@vizhub/runtime';
import { vizFilesToFileCollection } from '@vizhub/viz-utils';
import type { PortableVizInfo } from '../server/portableVizSession.js';
import { VZCodeContext } from './VZCodeContext';
import {
  isolatedPreviewHTML,
  previewBlocker,
} from './portablePreview';

declare const __VZ_RUNTIME_VERSION__: string;

export function PortableVizPanel({
  info,
  connected,
  pending,
}: {
  info: PortableVizInfo;
  connected: boolean;
  pending: boolean;
}) {
  const { content } = useContext(VZCodeContext);
  const frame = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [html, setHTML] = useState<string | null>(null);

  const files = content
    ? vizFilesToFileCollection(content.files)
    : null;
  const blocker = files
    ? previewBlocker(info, files, __VZ_RUNTIME_VERSION__)
    : 'Loading source…';

  async function saveCopy() {
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch(
        '/portable-viz/download',
        {
          credentials: 'same-origin',
        },
      );
      if (!response.ok) {
        throw new Error((await response.json()).error);
      }
      const url = URL.createObjectURL(
        await response.blob(),
      );
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'edited.viz';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus('Saved a copy. The original is unchanged.');
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function preview() {
    if (!files || blocker) return;
    if (
      !frame.current ||
      !('credentialless' in frame.current)
    ) {
      setStatus(
        'Isolated preview requires a browser with credentialless iframe support.',
      );
      return;
    }
    setBusy(true);
    setStatus('');
    setHTML(null);
    try {
      // V1 is a local HTML build (no Rollup, dependency resolver or
      // viz cache). Never invoke the normal auto-run runtime.
      const result = await build({ files });
      if (result.runtimeVersion !== info.runtime.mode) {
        throw new Error(
          'Runtime mode changed; preview refused.',
        );
      }
      setHTML(isolatedPreviewHTML(result.html));
      setStatus(
        'Preview of this edit snapshot. Run again to refresh.',
      );
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="right"
      style={{ flexDirection: 'column', minWidth: 0 }}
    >
      <section
        style={{
          padding: 12,
          background: '#f2f4f7',
          color: '#222',
        }}
      >
        <strong>{info.title}</strong>
        <p>
          Portable .viz · edits stay in memory until you
          save a copy.
        </p>
        <p>
          {info.runtime.package} {info.runtime.version} (
          {info.runtime.mode})
        </p>
        <button
          type="button"
          disabled={!connected || pending || busy || !files}
          onClick={saveCopy}
        >
          Save .viz copy
        </button>
        <button
          type="button"
          disabled={!!blocker || busy}
          onClick={preview}
        >
          Preview explicitly
        </button>
        {blocker && <p>{blocker}</p>}
        <p role="status">{status}</p>
        <p>
          Only edits to existing text files are saved.
          Preview never runs automatically.
        </p>
      </section>
      <iframe
        title="Isolated portable visualization preview"
        ref={(element) => {
          frame.current = element;
          if (element)
            element.setAttribute('credentialless', '');
        }}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={html ?? ''}
      />
    </div>
  );
}
