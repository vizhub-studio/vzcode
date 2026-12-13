import { useLayoutEffect, useRef } from 'react';
import { VizFileId } from '@vizhub/viz-types';
import { PaneId, Pane } from '../types';
import { EditorView } from 'codemirror';

export type EditorCacheValue = {
  editor: EditorView;
  shareDBDoc?: unknown;
  localPresence?: unknown;
  docPresence?: unknown;
  themeCompartment: any;
  languageCompartment?: any;
  scrollPosition?: number;
};

export type EditorCacheKey = string;

export const editorCacheKey = (
  fileId: VizFileId,
  paneId: PaneId,
): EditorCacheKey => fileId + '|' + paneId;

export type EditorCache = Map<
  EditorCacheKey,
  EditorCacheValue
>;

export const evictEditors = (
  cache: EditorCache,
  retain: (key: string, value: EditorCacheValue) => boolean,
) => {
  for (const [key, value] of cache) {
    if (!retain(key, value)) {
      cache.delete(key);
      value.editor.destroy();
    }
  }
};

const leafIds = (pane: Pane): string[] =>
  pane.type === 'leafPane'
    ? [pane.id]
    : pane.children.flatMap(leafIds);

export const useEditorCache = (
  document?: unknown,
  files?: Record<string, unknown> | null,
  pane?: Pane,
) => {
  const cache = useRef<EditorCache>(new Map()).current;
  useLayoutEffect(
    () => () => evictEditors(cache, () => false),
    [cache, document],
  );
  useLayoutEffect(() => {
    const panes = pane ? new Set(leafIds(pane)) : null;
    if (files)
      evictEditors(cache, (key, value) => {
        const split = key.lastIndexOf('|');
        return (
          value.shareDBDoc === document &&
          Object.hasOwn(files, key.slice(0, split)) &&
          (!panes || panes.has(key.slice(split + 1)))
        );
      });
  }, [cache, document, files, pane]);
  return cache;
};
