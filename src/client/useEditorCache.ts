import { useLayoutEffect, useRef } from 'react';
import { VizFileId } from '@vizhub/viz-types';
import { PaneId } from '../types';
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

export const evictEditors = (cache: EditorCache, retain: (key: string, value: EditorCacheValue) => boolean) => {
  for (const [key, value] of cache) {
    if (!retain(key,value)) { cache.delete(key); value.editor.destroy(); }
  }
};

export const useEditorCache = (document?: unknown, files?: Record<string, unknown> | null) => {
  const cache = useRef<EditorCache>(new Map()).current;
  useLayoutEffect(() => () => evictEditors(cache, () => false), [cache,document]);
  useLayoutEffect(() => {
    if (files) evictEditors(cache, (key, value) =>
      value.shareDBDoc === document && Object.hasOwn(files,key.slice(0,key.lastIndexOf('|'))));
  }, [cache,document,files]);
  return cache;
};
