import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { VZSidebar } from '../src/client/VZSidebar';
import { VZCodeContext } from '../src/client/VZCodeContext';
import { SplitPaneResizeContext } from '../src/client/SplitPaneResizeContext';
import type {
  EditorMediaAdapter,
  MediaEntry,
  MediaSnapshot,
} from '../src/media/types';

const listeners = new Set<() => void>();
const key = 'vz-media-fixture';
function read(): MediaSnapshot {
  return {
    state: 'writable',
    ...JSON.parse(localStorage.getItem(key) || '{}'),
    entries:
      JSON.parse(localStorage.getItem(key) || '{}')
        .entries || [],
  };
}
let snapshot = read();
function change(s: MediaSnapshot) {
  snapshot = s;
  localStorage.setItem(key, JSON.stringify(s));
  listeners.forEach((f) => f());
}
window.addEventListener('storage', (event) => {
  if (event.key === key) {
    snapshot = read();
    listeners.forEach((f) => f());
  }
});
const log: string[] = [];
const params = new URLSearchParams(location.search);
let disposed = 0;
const adapter: EditorMediaAdapter = {
  getSnapshot: () => snapshot,
  subscribe: (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  async upload(name, file, { signal, onProgress }) {
    log.push(
      'upload:' + name + ':' + (file instanceof File),
    );
    if (params.has('deny'))
      throw Error('Permission denied.');
    onProgress(0.5);
    if (params.has('slow'))
      await new Promise<void>((ok, fail) => {
        const timer = setTimeout(ok, 3000);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            fail(Error('Cancelled.'));
          },
          { once: true },
        );
      });
    signal.throwIfAborted();
    if (snapshot.entries.some((e) => e.name === name))
      throw Error('Exists.');
    const e = {
      name,
      mime: file.type,
      bytes: file.size,
      version: crypto.randomUUID(),
      reference: './' + name,
    };
    change({
      ...snapshot,
      entries: [...snapshot.entries, e],
    });
    return e;
  },
  async replace(old, file) {
    if (
      !snapshot.entries.some(
        (e) =>
          e.name === old.name && e.version === old.version,
      )
    )
      throw Error('Stale version.');
    const e = {
      ...old,
      version: crypto.randomUUID(),
      mime: file.type,
      bytes: file.size,
    };
    change({
      ...snapshot,
      entries: snapshot.entries.map((v) =>
        v === old ? e : v,
      ),
    });
    return e;
  },
  async remove(old) {
    change({
      ...snapshot,
      entries: snapshot.entries.filter(
        (e) => e.version !== old.version,
      ),
    });
  },
  async preview() {
    const url = URL.createObjectURL(
      new Blob(
        [
          '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="navy"/></svg>',
        ],
        { type: 'image/svg+xml' },
      ),
    );
    return {
      url,
      dispose() {
        URL.revokeObjectURL(url);
        disposed++;
      },
    };
  },
};
const writes: Record<string, string> = {};
(window as any).mediaTest = {
  log,
  writes,
  disposed: () => disposed,
  setState: (state: MediaSnapshot['state']) =>
    change({ ...snapshot, state }),
};
function Fixture() {
  const [files, setFiles] = useState({});
  return (
    <SplitPaneResizeContext.Provider
      value={
        {
          sidebarWidth: Math.min(360, innerWidth - 20),
          setSidebarView: () => {},
        } as any
      }
    >
      <VZCodeContext.Provider
        value={
          {
            files,
            createFile: (name: string, text: string) => {
              writes[name] = text;
              setFiles((f) => ({
                ...f,
                [name]: { name, text },
              }));
            },
            openTab: () => log.push('tab'),
            sidebarPresenceIndicators: [],
            connected: true,
            mediaAdapter: params.has('standalone')
              ? undefined
              : adapter,
            // Listing reads editor state for source rows. Fake only the surrounding host.
            tabState: [],
            pane: { type: 'leaf', tabs: [] },
            activePane: { type: 'leaf', tabs: [] },
          } as any
        }
      >
        <VZSidebar enableAIChat={false} />
      </VZCodeContext.Provider>
    </SplitPaneResizeContext.Provider>
  );
}
createRoot(document.getElementById('root')!).render(
  <Fixture />,
);
