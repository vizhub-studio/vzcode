import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findDesktopApp,
  launchDesktopApp,
} from '../src/desktop.js';

const accessUrl =
  'http://127.0.0.1:4000/#vzcode-token=private-token';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'vzcode desktop '),
  );
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A stand-in for the native app. */
function fakeApp(script: string) {
  const file = path.join(dir, 'app.mjs');
  fs.writeFileSync(
    file,
    '#!' +
      process.execPath +
      "\nimport fs from 'node:fs';\n" +
      script,
    { mode: 0o755 },
  );
  return file;
}

const launch = (executable: string) =>
  launchDesktopApp({ executable, accessUrl, cwd: dir });

describe('findDesktopApp', () => {
  const build = (name: string, modified: number) => {
    const file = path.join(dir, 'src-tauri/target', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    fs.utimesSync(file, modified, modified);
    return file;
  };

  it('finds nothing without a native build', () => {
    expect(findDesktopApp(dir)).toBeNull();
  });

  it('prefers the newest build, including targeted ones', () => {
    build('debug/vzcode', 100);
    const release = build('release/vzcode', 200);
    expect(findDesktopApp(dir)).toBe(release);
    const targeted = build(
      'aarch64-apple-darwin/release/bundle/macos/vzcode.app/Contents/MacOS/vzcode',
      300,
    );
    expect(findDesktopApp(dir)).toBe(targeted);
  });
});

describe.skipIf(process.platform === 'win32')(
  'launchDesktopApp',
  () => {
    it('sends the private address through stdin only', async () => {
      const app = launch(
        fakeApp(`
let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => fs.writeFileSync('seen.json', JSON.stringify({
  input, cwd: process.cwd(), args: process.argv, env: process.env,
})));
`),
      );
      await app.stop();
      expect(await app.exited).toBeNull();
      const seen = JSON.parse(
        fs.readFileSync(
          path.join(dir, 'seen.json'),
          'utf8',
        ),
      );
      expect(seen.input).toBe(accessUrl + '\n');
      expect(seen.cwd).toBe(fs.realpathSync(dir));
      expect(
        JSON.stringify([seen.args, seen.env]),
      ).not.toContain('private-token');
    }, 10000);

    it('kills an app that ignores the closed pipe', async () => {
      const app = launch(
        fakeApp('setInterval(() => {}, 1000);'),
      );
      await app.stop();
      expect(await app.exited).toContain('SIGKILL');
    }, 10000);

    it('reports a failed app, but not a closed one', async () => {
      expect(
        await launch(fakeApp('process.exit(3);')).exited,
      ).toContain('exit code 3');
      expect(
        await launch(fakeApp('process.exit(0);')).exited,
      ).toBeNull();
      expect(
        await launch(path.join(dir, 'missing')).exited,
      ).toContain('Unable to launch the desktop app');
    }, 10000);
  },
);
