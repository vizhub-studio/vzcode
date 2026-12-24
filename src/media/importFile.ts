import type {
  EditorMediaAdapter,
  MediaEntry,
  MediaTransfer,
} from './types.js';

export interface FileInput {
  path: string;
  file: File;
}
export type WriteSource = (
  path: string,
  text: string,
) => void;
const image = /\.(png|jpe?g|gif|bmp|webp|avif|ico|tiff?)$/i;
const av =
  /\.(m4[av]|mp[34]|aac|flac|ogg|og[av]|opus|wav|webm|mov|mpe?g|avi)$/i;
const source =
  /\.(txt|[cm]?js|jsx|[cm]?ts|tsx|mdx?|css|scss|sass|html?|xml|json|php|py|rb|java|c|cpp|h|hpp|csv|tsv|ya?ml|svelte|vue|toml|sh)$/i;

export function classify(file: File) {
  if (
    file.type === 'image/svg+xml' ||
    /\.svg$/i.test(file.name)
  )
    return 'svg';
  if (
    file.type.startsWith('image/') ||
    image.test(file.name)
  )
    return 'image';
  if (
    /^(audio|video)\//.test(file.type) ||
    av.test(file.name)
  )
    return 'av';
  if (
    file.type.startsWith('text/') ||
    /^application\/(json|javascript|typescript|xml|x-httpd-php)$/.test(
      file.type,
    ) ||
    ((!file.type ||
      file.type === 'application/octet-stream') &&
      source.test(file.name))
  )
    return 'text';
  return 'unknown';
}

function inlineImage(file: File, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    reader.onloadend = () =>
      signal.removeEventListener('abort', abort);
    reader.onerror = () =>
      reject(new Error('Could not read image.'));
    reader.onabort = () => reject(new Error('Cancelled.'));
    reader.onload = () =>
      resolve(String(reader.result).split(',')[1]);
    signal.throwIfAborted();
    signal.addEventListener('abort', abort, { once: true });
    reader.readAsDataURL(file);
  });
}

export async function importFile(
  { file, path }: FileInput,
  adapter: EditorMediaAdapter | undefined,
  transfer: MediaTransfer,
  sourceNames: () => readonly string[],
  createFile: WriteSource,
  replace?: MediaEntry,
) {
  const { signal } = transfer;
  const check = () => {
    signal.throwIfAborted();
    if (
      adapter &&
      adapter.getSnapshot().state !== 'writable'
    )
      throw new Error(
        adapter.getSnapshot().reason ||
          'Uploads are disabled.',
      );
    if (sourceNames().includes(path))
      throw new Error(
        'A source file already uses this path.',
      );
    const existing = adapter
      ?.getSnapshot()
      .entries.find((e) => e.name === path);
    if (
      replace
        ? !existing || existing.version !== replace.version
        : existing
    )
      throw new Error(
        replace
          ? 'This file changed. Select the current version to replace.'
          : 'Already exists. Use Replace on the file.',
      );
  };
  if (
    path
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          part.includes('\\') ||
          Array.from(part).some(
            (c) => c.charCodeAt(0) < 32,
          ),
      )
  )
    throw new Error('Invalid relative file path.');
  check();
  const kind = classify(file);
  if (
    adapter &&
    (kind === 'image' || kind === 'svg' || kind === 'av')
  ) {
    if (replace)
      await adapter.replace(replace, file, transfer);
    else await adapter.upload(path, file, transfer);
    return;
  }
  if (replace || kind === 'unknown' || kind === 'av')
    throw new Error('Unsupported file type.');
  if (kind === 'image') {
    const base64 = await inlineImage(file, signal);
    check();
    createFile(path, base64);
    return;
  }
  const bytes = await file.arrayBuffer();
  let body: string;
  try {
    body = new TextDecoder('utf-8', { fatal: true }).decode(
      bytes,
    );
  } catch {
    throw new Error('Not valid UTF-8 source text.');
  }
  if (body.includes('\0'))
    throw new Error('Binary data is not source text.');
  check();
  createFile(path, body);
}
