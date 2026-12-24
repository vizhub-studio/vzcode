import type { FileInput } from './importFile.js';

// Snapshot all handles synchronously: browsers clear DataTransfer after drop.
export function readDrop(
  data: DataTransfer,
  add: (input: FileInput) => void,
  error: (message: string) => void,
) {
  const walk = async (
    entry: FileSystemEntry,
    parent: string,
  ): Promise<void> => {
    const path = parent + entry.name;
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) =>
        (entry as FileSystemFileEntry).file(ok, fail),
      );
      add({ file, path });
    } else if (entry.isDirectory) {
      const reader = (
        entry as FileSystemDirectoryEntry
      ).createReader();
      for (;;) {
        const entries = await new Promise<
          FileSystemEntry[]
        >((ok, fail) => reader.readEntries(ok, fail));
        if (!entries.length) break;
        await Promise.all(
          entries.map((e) =>
            walk(e, path + '/').catch(() =>
              error(
                'Could not read ' + path + '/' + e.name,
              ),
            ),
          ),
        );
      }
    }
  };
  const items = Array.from(data.items || []).filter(
    (i) => i.kind === 'file',
  );
  if (!items.length) {
    Array.from(data.files).forEach((file) =>
      add({
        file,
        path: file.webkitRelativePath || file.name,
      }),
    );
    return;
  }
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (entry)
      void walk(entry, '').catch(() =>
        error('Could not read ' + entry.name),
      );
    else {
      const file = item.getAsFile();
      if (file)
        add({
          file,
          path: file.webkitRelativePath || file.name,
        });
    }
  }
}
