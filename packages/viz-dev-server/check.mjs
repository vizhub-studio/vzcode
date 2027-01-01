import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { writeViz } from '@vizhub/viz-format';
import { startVizServer } from './server.mjs';

const bytes = text => new TextEncoder().encode(text);
const html = '<html><body><output>loading</output><script>fetch("data/points.csv").then(r=>r.text()).then(text=>document.querySelector("output").textContent=text.trim())</script></body></html>';
const input = {
  title: 'Local chart', entry: 'index.html',
  runtime: { package: '@vizhub/runtime', version: '5.5.0', mode: 'v1' },
  dependencies: [], limitations: [],
  files: [
    { path: 'index.html', role: 'source', bytes: bytes(html) },
    { path: 'data/points.csv', role: 'data', mediaType: 'text/csv', bytes: bytes('x,y\n1,2\n') },
  ],
};
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'viz-dev-check-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'chart.viz');
  async function replace(data) {
    await writeFile(path + '.next', data);
    await rename(path + '.next', path);
  }
  await replace(await writeViz(input));
  return { path, replace };
}
async function until(fn) {
  for (let i = 0; i < 60; i++) {
    if (await fn()) return;
    await delay(100);
  }
  assert.fail('timed out waiting for refreshed preview');
}
test('loopback preview, isolated content, atomic replacement and recovery', async t => {
  const { path, replace } = await fixture(t);
  const server = await startVizServer(path, { port: 0 });
  t.after(() => server.close());
  const url = server.url;
  assert.equal(new URL(url).hostname, '127.0.0.1');
  assert.equal((await fetch(new URL('/', url))).status, 404);
  const { request } = await import('node:http');
  const wrongHost = await new Promise((ok, fail) => request(url, {
    headers: { Host: 'example.org' },
  }, res => { res.resume(); ok(res.statusCode); }).on('error', fail).end());
  assert.equal(wrongHost, 404);
  const shell = await (await fetch(url)).text();
  assert.match(shell, /credentialless sandbox="allow-scripts"/);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  const preview = await fetch(url + 'preview');
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get('content-security-policy'), /sandbox allow-scripts/);
  assert.match(preview.headers.get('content-security-policy'), /connect-src blob: data:/);
  assert.match(await preview.text(), /points\.csv/);
  await replace(bytes('not a zip'));
  await until(async () => (await fetch(url + 'preview')).status === 422);
  assert.ok((await (await fetch(url + 'status')).json()).error);
  await replace(await writeViz({ ...input, files: [
    { ...input.files[0], bytes: bytes('<html>Changed</html>') }, input.files[1],
  ] }));
  await until(async () => (await (await fetch(url + 'preview')).text()).includes('Changed'));
  await server.close();
  await assert.rejects(fetch(url));
});
test('refuses unsupported versions, entry modes and invalid archives before listening', async t => {
  const { path, replace } = await fixture(t);
  for (const [data, reason] of [
    [await writeViz({ ...input, runtime: { ...input.runtime, version: '1.0.0' } }), /not installed/],
    [await writeViz({ ...input, files: [...input.files, { path: 'index.js', role: 'source', bytes: bytes('') }] }), /v1 HTML/],
    [await writeViz({ ...input, dependencies: [{ specifier: 'd3', version: '7.9.0', locator: 'https://cdn.example.invalid/d3@7.9.0/index.js' }] }), /dependency/],
    [await writeViz({ ...input, limitations: [{ code: 'external-artifact-availability-not-verified', path: 'index.html' }] }), /dependency/],
    [await writeViz({ ...input, files: [...input.files, { path: 'image.bin', role: 'asset', bytes: new Uint8Array([0, 255]) }] }), /Unsupported portable file/],
    [bytes('broken'), /./],
  ]) {
    await replace(data);
    await assert.rejects(startVizServer(path, { port: 0 }), reason);
  }
});
test('CLI prints exactly one readiness URL and terminates cleanly on signal', async t => {
  const { path } = await fixture(t);
  const child = spawn(process.execPath, [fileURLToPath(new URL('./cli.mjs', import.meta.url)), path, '--port=0', '--json', '--no-watch'], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && !child.signalCode) child.kill(); });
  const done = once(child, 'exit');
  let out = '';
  child.stdout.on('data', chunk => { out += chunk; });
  await until(() => out.includes('\n') || child.exitCode !== null);
  const { url } = JSON.parse(out);
  assert.equal((await fetch(url)).status, 200);
  child.kill('SIGTERM');
  const [code, signal] = await done;
  // Windows terminates the process directly for SIGTERM.
  if (process.platform !== 'win32') assert.deepEqual([code, signal], [0, null]);
  await assert.rejects(fetch(url));
});
