import { test, expect } from '@playwright/test';
import { writeViz } from '@vizhub/viz-format';
import { mkdtemp, writeFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startVizServer } from '../packages/viz-dev-server/server.mjs';

test('renders archived CSV and refreshes after atomic replacement', async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), 'viz-playwright-'));
  const path = join(dir, 'chart.viz');
  const encode = (text: string) => new TextEncoder().encode(text);
  async function save(value: string) {
    const bytes = await writeViz({
      title: 'Preview', entry: 'index.html',
      runtime: { package: '@vizhub/runtime', mode: 'v1', version: '5.5.0' },
      dependencies: [], limitations: [],
      files: [
        { path: 'index.html', role: 'source', bytes: encode('<html><body><output></output><script>fetch("data/example.csv").then(r=>r.text()).then(s=>document.querySelector("output").textContent=s.trim())</script></body></html>') },
        { path: 'data/example.csv', role: 'data', mediaType: 'text/csv', bytes: encode(value) },
      ],
    });
    await writeFile(path + '.next', bytes);
    await rename(path + '.next', path);
  }
  let server;
  try {
    await save('value\n123');
    server = await startVizServer(path, { port: 0 });
    await page.goto(server.url);
    const value = page.frameLocator('iframe').locator('output');
    await expect(value).toHaveText('value\n123');
    await save('value\n456');
    await expect(value).toHaveText('value\n456');
    await expect(page).toHaveURL(server.url);
  } finally {
    await server?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
