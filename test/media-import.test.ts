import { describe, it, expect, vi } from 'vitest';
import { File } from 'node:buffer';
import { importFile } from '../src/media/importFile';
import type {
  EditorMediaAdapter,
  MediaEntry,
  MediaSnapshot,
} from '../src/media/types';

const png = new File(['test only'], 'mark.png', {
  type: 'image/png',
}) as unknown as globalThis.File;
const transfer = () => ({
  signal: new AbortController().signal,
  onProgress: vi.fn(),
});
const entry: MediaEntry = {
  name: 'mark.png',
  mime: 'image/png',
  bytes: 9,
  version: '1',
  reference: './mark.png',
};
function host(
  state: MediaSnapshot['state'] = 'writable',
  entries: MediaEntry[] = [],
) {
  return {
    getSnapshot: () => ({ state, entries }),
    subscribe: () => () => {},
    upload: vi.fn().mockResolvedValue(entry),
    replace: vi.fn().mockResolvedValue(entry),
    remove: vi.fn(),
    preview: vi.fn(),
  } satisfies EditorMediaAdapter;
}
describe('media import boundary', () => {
  it('passes the original File and nested logical path exactly once before any FileReader', async () => {
    const a = host();
    const create = vi.fn();
    const t = transfer();
    await importFile(
      { file: png, path: 'a/b/mark.png' },
      a,
      t,
      () => [],
      create,
    );
    expect(a.upload).toHaveBeenCalledExactlyOnceWith(
      'a/b/mark.png',
      png,
      t,
    );
    expect(create).not.toHaveBeenCalled();
  });
  it.each(['disabled', 'read-only'] as const)(
    'fails closed when %s',
    async (state) => {
      const a = host(state);
      const create = vi.fn();
      await expect(
        importFile(
          { file: png, path: png.name },
          a,
          transfer(),
          () => [],
          create,
        ),
      ).rejects.toThrow();
      expect(a.upload).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );
  it('never retries a rejected hosted upload through OT', async () => {
    const a = host();
    a.upload.mockRejectedValue(Error('denied'));
    const create = vi.fn();
    await expect(
      importFile(
        { file: png, path: png.name },
        a,
        transfer(),
        () => [],
        create,
      ),
    ).rejects.toThrow('denied');
    expect(create).not.toHaveBeenCalled();
    expect(a.upload).toHaveBeenCalledTimes(1);
  });
  it('checks collisions and stale replacement and passes the expected version', async () => {
    const a = host('writable', [entry]);
    const input = { file: png, path: png.name };
    const create = vi.fn();
    const t = transfer();
    await expect(
      importFile(input, a, t, () => [], create),
    ).rejects.toThrow('Already exists');
    await expect(
      importFile(input, a, t, () => [], create, {
        ...entry,
        version: 'old',
      }),
    ).rejects.toThrow('changed');
    expect(a.replace).not.toHaveBeenCalled();
    await importFile(input, a, t, () => [], create, entry);
    expect(a.replace).toHaveBeenCalledExactlyOnceWith(
      entry,
      png,
      t,
    );
    expect(a.upload).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
  it('rejects source collisions, ambiguous paths and mislabeled binary text', async () => {
    const create = vi.fn();
    const a = host();
    await expect(
      importFile(
        { file: png, path: 'mark.png' },
        a,
        transfer(),
        () => ['mark.png'],
        create,
      ),
    ).rejects.toThrow('source');
    await expect(
      importFile(
        { file: png, path: '../mark.png' },
        a,
        transfer(),
        () => [],
        create,
      ),
    ).rejects.toThrow('path');
    const binary = new File(
      [new Uint8Array([0xff])],
      'bytes.txt',
      { type: 'text/plain' },
    ) as unknown as globalThis.File;
    await expect(
      importFile(
        { file: binary, path: 'bytes.txt' },
        a,
        transfer(),
        () => [],
        create,
      ),
    ).rejects.toThrow('UTF-8');
    expect(create).not.toHaveBeenCalled();
    expect(a.upload).not.toHaveBeenCalled();
  });
});
