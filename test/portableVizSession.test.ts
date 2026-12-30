import { describe, expect, it } from 'vitest';
import { readViz, writeViz } from '@vizhub/viz-format';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diff } from '../src/ot.js';
import { createVZCodeServer } from '../src/server/createServer.js';
import { openPortableViz } from '../src/server/portableVizSession.js';
import {
  previewBlocker,
  isolatedPreviewHTML,
} from '../src/client/portablePreview';

const encoder = new TextEncoder();
const html =
  '<!doctype html><h1>Before</h1><script>fetch("data/points.csv")</script>';
const csv = encoder.encode('x,y\r\n1,2\r\n');
const runtime = {
  package: '@vizhub/runtime' as const,
  mode: 'v1',
  version: '5.5.0',
};
const input = {
  title: 'Portable example',
  description: 'A local CSV',
  attribution: 'Fixture author',
  license: 'MIT',
  entry: 'index.html',
  runtime,
  dependencies: [],
  limitations: [],
  files: [
    {
      path: 'index.html',
      role: 'source' as const,
      bytes: encoder.encode(html),
    },
    {
      path: 'data/points.csv',
      role: 'data' as const,
      mediaType: 'text/csv',
      bytes: csv,
    },
  ],
};

describe('portable document session', () => {
  it('edits through ShareDB then downloads a new copy with preserved metadata and CSV', async () => {
    const bytes = await writeViz(input);
    const session = await openPortableViz(bytes);
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), 'vz-viz-test-'),
    );
    const server = createVZCodeServer({
      cwd: root,
      portableViz: session,
      serveStaticDir: null,
    });
    try {
      await server.ready;
      const port = await server.listen(0, '127.0.0.1');
      const base = 'http://127.0.0.1:' + port;
      const headers = {
        Authorization: 'Bearer ' + server.accessToken,
      };
      expect(
        (await fetch(base + '/portable-viz/download'))
          .status,
      ).toBe(401);
      expect(
        (
          await fetch(base + '/portable-viz/status', {
            headers,
          })
        ).ok,
      ).toBe(true);
      expect(
        await (
          await fetch(base + '/ai-chat-models', { headers })
        ).json(),
      ).toEqual({ enabled: false, modelConfig: null });
      const doc = server.shareDBDoc;
      const next = structuredClone(doc.data);
      const id = Object.keys(next.files).find(
        (key) => next.files[key].name === 'index.html',
      )!;
      next.files[id].text = html.replace('Before', 'After');
      await new Promise<void>((resolve, reject) =>
        doc.submitOp(diff(doc.data, next), (error) =>
          error ? reject(error) : resolve(),
        ),
      );
      const response = await fetch(
        base + '/portable-viz/download',
        { headers },
      );
      expect(response.ok).toBe(true);
      expect(
        response.headers.get('content-disposition'),
      ).toContain('edited.viz');
      const saved = new Uint8Array(
        await response.arrayBuffer(),
      );
      // Read the first ZIP local header independently of the shared codec.
      const header = new DataView(
        saved.buffer,
        saved.byteOffset,
        saved.byteLength,
      );
      expect(header.getUint32(0, true)).toBe(0x04034b50);
      const nameLength = header.getUint16(26, true);
      expect(
        new TextDecoder().decode(
          saved.subarray(30, 30 + nameLength),
        ),
      ).toBe('viz.json');
      const edited = await readViz(saved);
      const original = await readViz(bytes);
      expect(edited.manifest.title).toBe(
        original.manifest.title,
      );
      expect(edited.manifest.description).toBe(
        original.manifest.description,
      );
      expect(edited.manifest.license).toBe(
        original.manifest.license,
      );
      expect(edited.manifest.attribution).toBe(
        original.manifest.attribution,
      );
      expect(edited.manifest.runtime).toEqual(runtime);
      expect(edited.files.get('data/points.csv')).toEqual(
        csv,
      );
      expect(
        edited.manifest.files.find((file) =>
          file.path.endsWith('.csv'),
        ),
      ).toEqual(
        original.manifest.files.find((file) =>
          file.path.endsWith('.csv'),
        ),
      );
      expect(
        new TextDecoder().decode(
          edited.files.get('index.html'),
        ),
      ).toContain('After');
      expect(
        new TextDecoder().decode(
          original.files.get('index.html'),
        ),
      ).toContain('Before');
      expect(fs.readdirSync(root)).toEqual([]);
      expect(() => server.save()).toThrow('Save .viz copy');
      expect(
        (
          await fetch(base + '/ai-chat-message', {
            method: 'POST',
            headers,
          })
        ).status,
      ).toBe(403);
    } finally {
      await server.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses unsupported assets and unsavable path changes', async () => {
    const archive = await writeViz({
      ...input,
      files: [
        ...input.files,
        {
          path: 'picture.png',
          role: 'asset',
          bytes: new Uint8Array([0, 255]),
        },
      ],
    });
    await expect(openPortableViz(archive)).rejects.toThrow(
      'Unsupported portable file',
    );
    const session = await openPortableViz(
      await writeViz(input),
    );
    const changed = structuredClone(session.initialFiles);
    delete changed[Object.keys(changed)[0]];
    await expect(session.save(changed)).rejects.toThrow(
      'existing files only',
    );
  });

  it('preserves original bytes even for CRLF without editing', async () => {
    const session = await openPortableViz(
      await writeViz(input),
    );
    const copy = await readViz(
      await session.save(session.initialFiles),
    );
    expect(copy.files.get('data/points.csv')).toEqual(csv);
  });
});

describe('explicit portable preview policy', () => {
  const info = {
    title: input.title,
    runtime,
    externalDependencies: 0,
    limitations: 0,
  };
  const files = {
    'index.html': html,
    'data/points.csv': 'x,y\n1,2\n',
  };
  it('checks exact version and mode and blocks unresolved dependencies', () => {
    expect(previewBlocker(info, files, '5.5.0')).toBeNull();
    expect(previewBlocker(info, files, '5.6.0')).toContain(
      'not installed',
    );
    expect(
      previewBlocker(
        { ...info, externalDependencies: 1 },
        files,
        '5.5.0',
      ),
    ).toContain('dependency');
    expect(
      previewBlocker(
        info,
        { ...files, 'index.js': '' },
        '5.5.0',
      ),
    ).toContain('v1 HTML');
    expect(
      previewBlocker(
        { ...info, limitations: 1 },
        files,
        '5.5.0',
      ),
    ).toContain('dependency');
  });
  it('inserts the restrictive policy before authored markup', () => {
    const output = isolatedPreviewHTML(html);
    expect(
      output.indexOf('Content-Security-Policy'),
    ).toBeLessThan(output.indexOf('<h1>'));
    expect(output).toContain("default-src 'none'");
    expect(output).toContain('connect-src blob: data:');
  });
});
