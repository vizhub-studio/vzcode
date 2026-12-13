import { expect, it, vi } from 'vitest';
import {
  evictEditors,
  type EditorCache,
  type EditorCacheValue,
} from '../src/client/useEditorCache';
it('destroys only evicted cached editors and does not destroy twice', () => {
  const a = vi.fn(),
    b = vi.fn(),
    c = vi.fn();
  const value = (destroy: () => void) =>
    ({
      editor: { destroy },
    }) as unknown as EditorCacheValue;
  const cache: EditorCache = new Map([
    ['a|root', value(a)],
    ['b|root', value(b)],
    ['a|right', value(c)],
  ]);
  evictEditors(cache, (key) => key.startsWith('b|'));
  expect(a).toHaveBeenCalledOnce();
  expect(c).toHaveBeenCalledOnce();
  expect(b).not.toHaveBeenCalled();
  evictEditors(cache, () => false);
  evictEditors(cache, () => false);
  expect(b).toHaveBeenCalledOnce();
  expect(a).toHaveBeenCalledOnce();
  expect(cache.size).toBe(0);
});
