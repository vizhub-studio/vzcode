import { readViz, writeViz } from '@vizhub/viz-format';
import { randomId } from '../randomId.js';
import type { WorkspaceFiles } from './workspaceSync.js';

export const PORTABLE_MAX_BYTES = 20 * 1024 * 1024;

const limits = {
  maxArchiveBytes: PORTABLE_MAX_BYTES,
  maxMemberBytes: 5 * 1024 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxEntries: 256,
  maxManifestBytes: 256 * 1024,
};

const sourceExtension = /\.(html|css|js|jsx|json|md|txt)$/i;
const decode = (bytes: Uint8Array) => {
  // Keep the BOM and original line endings; the digest is over bytes.
  const text = new TextDecoder('utf-8', {
    fatal: true,
    ignoreBOM: true,
  }).decode(bytes);
  if (text.includes('\0')) {
    throw new Error(
      'NUL is not supported in editable text',
    );
  }
  return text;
};

export interface PortableVizInfo {
  title: string;
  runtime: {
    package: string;
    version: string;
    mode: string;
  };
  externalDependencies: number;
  limitations: number;
}

export async function openPortableViz(bytes: Uint8Array) {
  const { manifest, files } = await readViz(bytes, limits);
  if (manifest.entry !== 'index.html') {
    throw new Error('Only root index.html is supported');
  }
  const initialFiles: WorkspaceFiles = {};
  const originalTexts = new Map<string, string>();
  const directories = new Set<string>();
  for (const file of manifest.files) {
    if (
      !(
        file.role === 'source' &&
        sourceExtension.test(file.path)
      ) &&
      !(file.role === 'data' && /\.csv$/i.test(file.path))
    ) {
      throw new Error(
        'Unsupported portable file: ' + file.path,
      );
    }
    // CodeMirror edits LF text; untouched bytes are retained independently.
    const text = decode(files.get(file.path)!).replace(
      /\r\n?/g,
      '\n',
    );
    originalTexts.set(file.path, text);
    initialFiles[randomId()] = { name: file.path, text };
    const segments = file.path.split('/');
    segments.pop();
    while (segments.length) {
      directories.add(segments.join('/') + '/');
      segments.pop();
    }
  }
  for (const name of directories) {
    initialFiles[randomId()] = { name, text: null };
  }

  const info: PortableVizInfo = {
    title: manifest.title,
    runtime: manifest.runtime,
    externalDependencies: manifest.dependencies.length,
    limitations: manifest.limitations.length,
  };

  async function save(current: WorkspaceFiles) {
    const entries = Object.values(current);
    const texts = new Map(
      entries
        .filter((file) => file.text !== null)
        .map((file) => [file.name, file.text!]),
    );
    if (
      texts.size !== originalTexts.size ||
      entries.length !== Object.keys(initialFiles).length ||
      entries.some(
        (file) =>
          file.text === null && !directories.has(file.name),
      ) ||
      [...originalTexts.keys()].some(
        (path) => !texts.has(path),
      )
    ) {
      throw new Error(
        'This version saves edits to existing files only. Restore any added, removed or renamed files.',
      );
    }
    return writeViz(
      {
        title: manifest.title,
        entry: manifest.entry,
        runtime: manifest.runtime,
        dependencies: manifest.dependencies,
        limitations: manifest.limitations,
        ...(manifest.description === undefined
          ? {}
          : { description: manifest.description }),
        ...(manifest.license === undefined
          ? {}
          : { license: manifest.license }),
        ...(manifest.attribution === undefined
          ? {}
          : { attribution: manifest.attribution }),
        files: manifest.files.map((item) => {
          const text = texts.get(item.path)!;
          const bytes =
            text === originalTexts.get(item.path)
              ? files.get(item.path)!
              : new TextEncoder().encode(text);
          if (
            decode(bytes).replace(/\r\n?/g, '\n') !== text
          ) {
            throw new Error(
              'Invalid editable text: ' + item.path,
            );
          }
          return {
            path: item.path,
            role: item.role,
            ...(item.mediaType === undefined
              ? {}
              : { mediaType: item.mediaType }),
            bytes,
          };
        }),
      },
      limits,
    );
  }

  return { initialFiles, info, save };
}

export type PortableVizSession = Awaited<
  ReturnType<typeof openPortableViz>
>;
