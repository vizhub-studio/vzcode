import { open } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { readViz } from '@vizhub/viz-format';
import { build } from '@vizhub/runtime';
import { previewBlocker } from './policy.mjs';

// Same preview profile as VZCode. Never install anything from a manifest.
const limits = {
  maxArchiveBytes: 20 * 1024 * 1024,
  maxMemberBytes: 5 * 1024 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxEntries: 256,
  maxManifestBytes: 256 * 1024,
};
const installed = JSON.parse(readFileSync(
  findPackageJSON('@vizhub/runtime', import.meta.url), 'utf8',
)).version;

export async function compileArchive(path) {
  if (!/\.viz$/i.test(path)) throw new Error('Expected a .viz archive');
  const file = await open(path, 'r');
  let bytes;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limits.maxArchiveBytes)
      throw new Error('Expected a regular .viz file of at most 20 MiB');
    // Bound allocation even if a writer grows the file after stat.
    bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) throw new Error('Archive changed during read');
      offset += bytesRead;
    }
    if ((await file.stat()).size !== stat.size)
      throw new Error('Archive changed during read');
  } finally {
    await file.close();
  }
  const { manifest, files } = await readViz(bytes, limits);
  if (manifest.entry !== 'index.html') throw new Error('Expected root index.html');
  const source = Object.create(null);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const { path, role } of manifest.files) {
    if (!(role === 'source' && /\.(html|css|js|jsx|json|md|txt)$/i.test(path)) &&
        !(role === 'data' && /\.csv$/i.test(path)))
      throw new Error('Unsupported portable file: ' + path);
    const text = decoder.decode(files.get(path));
    if (text.includes('\0')) throw new Error('Unsupported NUL in ' + path);
    source[path] = text;
  }
  const reason = previewBlocker({
    runtime: manifest.runtime,
    externalDependencies: manifest.dependencies.length,
    limitations: manifest.limitations.length,
  }, source, installed);
  if (reason) throw new Error(reason);
  const result = await build({ files: source });
  if (result.runtimeVersion !== manifest.runtime.mode)
    throw new Error('Runtime mode changed during build');
  return result.html;
}
