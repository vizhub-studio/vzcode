// Opens two workspaces in the locally built native app at once, and
// checks from inside their previews that each window shows its own files
// and that visualization code can't reach the editor, its session or
// native features. Then checks that each window goes away with its CLI.
//
// Prerequisites: npm run build-release and a native build.
// Usage: node scripts/smoke-desktop.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(
  new URL('../dist/cli.js', import.meta.url),
);
const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await sleep(100);
  }
  throw new Error('Timed out waiting for ' + what);
}

// Previews report here. They have no origin of their own, so this is a
// separate server that accepts any origin.
const reports = {};
const reporter = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://reporter');
  const name = url.searchParams.get('name');
  if (name) {
    reports[name] = {
      at: Date.now(),
      report: JSON.parse(url.searchParams.get('report')),
    };
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end();
});
await new Promise((resolve) =>
  reporter.listen(0, '127.0.0.1', resolve),
);
const reportUrl =
  'http://127.0.0.1:' + reporter.address().port + '/';

const probe = (name) => `
const attempt = async (read) => {
  try {
    return await read();
  } catch {
    return 'blocked';
  }
};
const editor = document.baseURI;
const report = {
  parentPage: await attempt(() => parent.document.title),
  nativeBridge: await attempt(
    () => typeof parent.__TAURI_INTERNALS__,
  ),
  ownBridge: typeof window.__TAURI_INTERNALS__,
  session: await attempt(async () =>
    (await fetch(new URL('/auth/status', editor), {
      credentials: 'include',
    })).status,
  ),
};
const send = () =>
  fetch(${JSON.stringify(reportUrl)} + '?' + new URLSearchParams({
    name: ${JSON.stringify(name)},
    report: JSON.stringify(report),
  })).catch(() => {});
send();
setInterval(send, 500);
`;

if (process.platform === 'win32') {
  process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS =
    '--remote-debugging-port=9333';
}

const tmp = fs.mkdtempSync(
  path.join(os.tmpdir(), 'vzcode desktop smoke '),
);
const children = [];

function start(name) {
  const workspace = path.join(tmp, name);
  fs.mkdirSync(workspace);
  fs.writeFileSync(
    path.join(workspace, 'index.html'),
    '<!doctype html><body><script type="module" src="./index.js"></script></body>\n',
  );
  fs.writeFileSync(
    path.join(workspace, 'index.js'),
    probe(name),
  );
  const child = spawn(
    process.execPath,
    [cli, workspace, '--desktop', '--port', '0'],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  child.output = '';
  child.stdout.on('data', (chunk) => {
    child.output += chunk;
    process.stdout.write(chunk);
  });
  children.push(child);
  return child;
}

try {
  const windows = {
    'first window': start('first window'),
    'second window': start('second window'),
  };

  for (const [name, child] of Object.entries(windows)) {
    const report = await until(
      'the preview in the ' + name,
      () => {
        assert.equal(
          child.exitCode,
          null,
          'The CLI for the ' + name + ' exited',
        );
        return reports[name]?.report;
      },
      60000,
    );
    console.log(name, report);
    assert.deepEqual(report, {
      parentPage: 'blocked',
      nativeBridge: 'blocked',
      ownBridge: 'undefined',
      session: 'blocked',
    });
    assert.ok(
      !child.output.includes('vzcode-token'),
      'The CLI printed the private link',
    );
  }

  for (const [name, child] of Object.entries(windows)) {
    const seen = Date.now();
    await until(
      'the ' + name + ' to still be open',
      () => reports[name].at > seen,
      15000,
    );
    // Ends the CLI without letting it clean up. Its window must notice.
    child.kill('SIGKILL');
    await sleep(3000);
    const last = reports[name].at;
    await sleep(3000);
    assert.equal(
      reports[name].at,
      last,
      'The ' + name + ' outlived its CLI',
    );
    console.log(name + ' closed with its CLI');
  }
} catch (error) {
  // TEMPORARY: find out why Windows previews never report.
  const facts = [error.message];
  if (process.platform === 'win32') {
    const targets = async () =>
      (
        await (
          await fetch('http://127.0.0.1:9333/json/list', {
            signal: AbortSignal.timeout(5000),
          })
        ).json()
      ).map(({ type, title, url }) => [
        type,
        title,
        url.replace(/token=.*/, 'token=[hidden]'),
      ]);
    const note = async (label, read) => {
      try {
        facts.push(
          label + ': ' + JSON.stringify(await read()),
        );
      } catch (problem) {
        facts.push(
          label +
            ' failed: ' +
            problem.message +
            ' ' +
            problem.cause,
        );
      }
    };
    const processes = () =>
      execFileSync('powershell', [
        '-Command',
        'Get-Process vzcode,msedgewebview2 -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessName + " " + $_.Id + " responding=" + $_.Responding + " title=" + $_.MainWindowTitle }',
      ])
        .toString()
        .split('\r\n');
    await note('processes', processes);
    await note('webview targets', targets);
    for (const child of children) child.kill('SIGKILL');
    await sleep(4000);
    await note('processes after CLI kill', processes);
    const { findDesktopApp } =
      await import('../dist/desktop.js');
    const app = spawn(
      findDesktopApp(
        fileURLToPath(new URL('..', import.meta.url)),
      ),
      [],
      { stdio: 'ignore' },
    );
    await sleep(8000);
    await note('start page processes', processes);
    await note('start page targets', targets);
    app.kill();
  }
  facts.push(
    'CLI output: ' +
      children
        .map((c) => c.output + ' exit=' + c.exitCode)
        .join(' || '),
  );
  console.log(
    '::error title=Desktop smoke::' +
      facts.join('%0A').replace(/\r?\n/g, ' / '),
  );
  throw error;
} finally {
  for (const child of children) child.kill('SIGKILL');
  reporter.closeAllConnections();
  reporter.close();
  await sleep(500);
  fs.rmSync(tmp, {
    recursive: true,
    force: true,
    maxRetries: 5,
  });
}
