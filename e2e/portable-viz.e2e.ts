import { test, expect } from '@playwright/test';
import { readViz, writeViz } from '@vizhub/viz-format';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const runtime = {
  package: '@vizhub/runtime' as const,
  version: '5.5.0',
  mode: 'v1',
};

const html = `<!doctype html><html><head></head><body>
<div id="result">Before</div>
<script>
fetch('data/points.csv').then(r => r.text()).then(text => {
  document.querySelector('#result').textContent = 'Before: ' + text.trim();
});
fetch('https://portable-fixture.invalid/probe').catch(() => {});
</script></body></html>`;

function accessURL(child: ReturnType<typeof spawn>) {
  return new Promise<string>((resolve, reject) => {
    let output = '';
    const timer = setTimeout(
      () =>
        reject(new Error('CLI startup timeout: ' + output)),
      15_000,
    );
    const read = (data: Buffer) => {
      output += data.toString();
      const match = output.match(
        /Editor is live at (http:\/\/127\.0\.0\.1:\d+\/\?file=index\.html#vzcode-token=[a-f0-9]{64})/,
      );
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', () => {
      clearTimeout(timer);
      reject(new Error('CLI exited: ' + output));
    });
  });
}

test('packed CLI opens silently, previews local CSV explicitly, and saves edited copy', async ({
  page,
}) => {
  test.skip(
    process.env.VZCODE_PACKED_E2E !== '1',
    'Requires explicitly built portable CLI artifact',
  );
  // Run after the shared codec dependency has been installed and the
  // client/server distributable built by the release verification process.
  const cli = fileURLToPath(
    new URL('../dist/cli.js', import.meta.url),
  );
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), 'portable-e2e-'),
  );
  const source = path.join(root, 'chart.viz');
  const encoder = new TextEncoder();
  const csv = encoder.encode('x,y\n1,2\n');
  const archive = await writeViz({
    title: 'Portable fixture',
    license: 'MIT',
    attribution: 'Fixture author',
    entry: 'index.html',
    runtime,
    dependencies: [],
    limitations: [],
    files: [
      {
        path: 'index.html',
        role: 'source',
        bytes: encoder.encode(html),
      },
      { path: 'data/points.csv', role: 'data', bytes: csv },
    ],
  });
  fs.writeFileSync(source, archive);
  const child = spawn(process.execPath, [
    cli,
    source,
    '--port=0',
    '--no-open',
  ]);
  try {
    const url = await accessURL(child);
    const externalRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith('https://'))
        externalRequests.push(request.url());
    });
    await page.goto(url);
    const preview = page.getByRole('button', {
      name: 'Preview explicitly',
    });
    await expect(preview).toBeEnabled();
    const frame = page.frameLocator(
      'iframe[title="Isolated portable visualization preview"]',
    );
    await expect(frame.locator('#result')).toHaveCount(0);
    await preview.click();
    await expect(frame.locator('#result')).toContainText(
      '1,2',
    );
    expect(externalRequests).toEqual([]);

    // Open the archived source in the ordinary CodeMirror editor.
    const editor = page.locator('.cm-content').first();
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(
      html.replaceAll('Before', 'After'),
    );
    const save = page.getByRole('button', {
      name: 'Save .viz copy',
    });
    await expect(save).toBeEnabled();
    const downloaded = page.waitForEvent('download');
    await save.click();
    const download = await downloaded;
    const saved = await readViz(
      new Uint8Array(
        fs.readFileSync((await download.path())!),
      ),
    );
    expect(
      new TextDecoder().decode(
        saved.files.get('index.html'),
      ),
    ).toContain('After');
    expect(saved.files.get('data/points.csv')).toEqual(csv);
    expect(saved.manifest.runtime).toEqual(runtime);
    expect(saved.manifest.license).toBe('MIT');
    expect(saved.manifest.attribution).toBe(
      'Fixture author',
    );
    expect(new Uint8Array(fs.readFileSync(source))).toEqual(
      archive,
    );
  } finally {
    child.kill('SIGINT');
    fs.rmSync(root, { recursive: true, force: true });
  }
});
