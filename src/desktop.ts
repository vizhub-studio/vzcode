import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Tells the app to read its workspace address from stdin. */
export const SESSION_FLAG = '--session-from-stdin';

const STOP_TIMEOUT_MS = 3000;

/**
 * Finds the newest native app built in a source checkout. The npm
 * package intentionally does not include one.
 */
export function findDesktopApp(
  root: string,
): string | null {
  const target = path.join(root, 'src-tauri', 'target');
  if (!fs.existsSync(target)) return null;

  // `--target` builds go to target/<triple>/<profile>.
  const parents = [
    target,
    ...fs
      .readdirSync(target, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(target, entry.name)),
  ];
  const builds = parents
    .flatMap((parent) =>
      ['debug', 'release'].flatMap((profile) =>
        [
          'bundle/macos/vzcode.app/Contents/MacOS/vzcode',
          'vzcode',
          'vzcode.exe',
        ].map((file) => path.join(parent, profile, file)),
      ),
    )
    .flatMap((file) => {
      const stat = fs.statSync(file, {
        throwIfNoEntry: false,
      });
      return stat?.isFile()
        ? [{ file, modified: stat.mtimeMs }]
        : [];
    })
    .sort((a, b) => b.modified - a.modified);
  return builds[0]?.file ?? null;
}

export type DesktopApp = {
  /**
   * Resolves once the app is gone, with a message if it failed rather
   * than being closed.
   */
  exited: Promise<string | null>;
  /** Asks the app to close, and kills it if it does not. */
  stop: () => Promise<void>;
};

/**
 * Opens a workspace in the native app. The address contains the access
 * token, so it goes through a pipe rather than arguments or environment
 * variables, which other programs can read. The app also closes when the
 * pipe does, so it can't outlive this process, however this one ends.
 */
export function launchDesktopApp({
  executable,
  accessUrl,
  cwd,
}: {
  executable: string;
  accessUrl: string;
  cwd: string;
}): DesktopApp {
  const child = spawn(executable, [SESSION_FLAG], {
    cwd,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  // If the app is already gone, `exited` reports it.
  child.stdin.on('error', () => {});
  child.stdin.write(accessUrl + '\n');

  const exited = new Promise<string | null>((resolve) => {
    child.once('error', (error) =>
      resolve(
        'Unable to launch the desktop app: ' +
          error.message,
      ),
    );
    child.once('exit', (code, signal) => {
      const stopped =
        code === 0 ||
        signal === 'SIGINT' ||
        signal === 'SIGTERM';
      resolve(
        stopped
          ? null
          : 'The desktop app stopped unexpectedly (' +
              (signal ?? 'exit code ' + code) +
              ').',
      );
    });
  });

  const stop = async () => {
    child.stdin.end();
    const timer = setTimeout(
      () => child.kill('SIGKILL'),
      STOP_TIMEOUT_MS,
    );
    await exited;
    clearTimeout(timer);
  };

  return { exited, stop };
}
