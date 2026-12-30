#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import open from 'open';
import {
  findDesktopApp,
  launchDesktopApp,
  type DesktopApp,
} from './desktop.js';
import { createVZCodeServer } from './server/createServer.js';

const DEFAULT_PORT = 3030;
const HOST = '127.0.0.1';
const __dirname = path.dirname(
  fileURLToPath(import.meta.url),
);

type CLIOptions = {
  directory: string;
  port: number;
  openBrowser: boolean;
  desktop: boolean;
  help: boolean;
};

const usage = [
  'VZCode - Multiplayer Code Editor',
  '',
  'Usage: vzcode [directory] [options]',
  '',
  'Starts the browser editor for a local workspace (defaults to ".").',
  '',
  'Options:',
  '  --help, -h       Show this help message',
  '  --browser        Use the browser editor (the default)',
  '  --desktop        Launch a locally built Tauri application (experimental)',
  '  --no-open        Start the server without opening a browser',
  '  --port=<port>    HTTP/WebSocket port (default: 3030)',
  '  --port <port>    Equivalent to --port=<port>',
  '',
  'Examples:',
  '  vzcode .',
  '  vzcode ./my-project --port=4000',
  '  vzcode --no-open',
  '',
  'VZCode listens on 127.0.0.1 only. Do not expose its unauthenticated',
  'workspace editing server to untrusted networks.',
].join('\n');

function parsePort(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new Error('Invalid port: ' + value);
  }
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port > 65535) {
    throw new Error(
      'Port must be between 0 and 65535: ' + value,
    );
  }
  return port;
}

function parseOptions(args: string[]): CLIOptions {
  const options: CLIOptions = {
    directory: '.',
    port: DEFAULT_PORT,
    openBrowser: true,
    desktop: false,
    help: false,
  };

  let hasDirectory = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--browser') {
      continue;
    }
    if (arg === '--desktop') {
      options.desktop = true;
      continue;
    }
    if (arg === '--no-open') {
      options.openBrowser = false;
      continue;
    }
    if (arg === '--port' || arg.startsWith('--port=')) {
      const value =
        arg === '--port'
          ? args[++i]
          : arg.slice('--port='.length);
      if (value === undefined) {
        throw new Error('Missing value for --port');
      }
      options.port = parsePort(value);
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error('Unknown option: ' + arg);
    }
    if (hasDirectory) {
      throw new Error(
        'Provide at most one workspace directory',
      );
    }
    options.directory = arg;
    hasDirectory = true;
  }

  return options;
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  if (options.help) {
    console.log(usage);
    return;
  }

  const directory = path.resolve(options.directory);
  if (
    !fs.existsSync(directory) ||
    !fs.statSync(directory).isDirectory()
  ) {
    throw new Error(
      'Workspace is not a directory: ' + directory,
    );
  }

  const desktopBinary = options.desktop
    ? findDesktopApp(path.resolve(__dirname, '..'))
    : null;
  if (options.desktop && !desktopBinary) {
    throw new Error(
      'Tauri application not found. Build it with npm run tauri:build, ' +
        'or omit --desktop to use the browser editor.',
    );
  }

  const server = createVZCodeServer({ cwd: directory });
  await server.ready;
  let actualPort: number;
  try {
    // Local-only until authenticated remote collaboration exists.
    actualPort = await server.listen(options.port, HOST);
  } catch (error) {
    await server.close();
    if (error.code === 'EADDRINUSE') {
      throw new Error(
        'Port ' +
          options.port +
          ' is already in use. VZCode may already be running there. ' +
          'Use --port=<port> to choose another port.',
      );
    }
    throw error;
  }

  const url = 'http://' + HOST + ':' + actualPort;
  console.log('Workspace: ' + directory);
  const accessUrl =
    url + '/#vzcode-token=' + server.accessToken;
  if (desktopBinary) {
    // The window gets the private link directly, so don't print it.
    console.log('Opening the desktop window.');
  } else {
    console.log('Editor is live at ' + accessUrl);
    console.log(
      'Keep this private link secret; it grants workspace editing access.',
    );
  }
  console.log('Press Ctrl+C to stop VZCode.');

  let desktopApp: DesktopApp | null = null;
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    try {
      await desktopApp?.stop();
      await server.close();
    } catch (error) {
      console.error('Failed to stop VZCode:', error);
      process.exitCode = 1;
    }
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  if (desktopBinary) {
    desktopApp = launchDesktopApp({
      executable: desktopBinary,
      accessUrl,
      cwd: directory,
    });
    const failure = await desktopApp.exited;
    if (failure && !closing) {
      console.error(
        failure +
          ' Omit --desktop to use the browser editor.',
      );
      process.exitCode = 1;
    }
    await shutdown();
  } else if (options.openBrowser) {
    try {
      await open(accessUrl);
    } catch (error) {
      console.warn(
        'Could not open a browser automatically. Visit ' +
          url,
        error,
      );
    }
  }
}

main().catch((error) => {
  console.error('VZCode: ' + (error.message ?? error));
  process.exitCode = 1;
});
