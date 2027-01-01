#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { startVizServer } from './server.mjs';

const usage = 'Usage: viz-dev path/to/chart.viz [--port 4173] [--no-watch] [--json]';
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      port: { type: 'string', default: '4173' },
      'no-watch': { type: 'boolean' },
      json: { type: 'boolean' },
    },
  });
  if (values.help) console.log(usage);
  else {
    if (positionals.length !== 1) throw new Error(usage);
    if (!/^\d+$/.test(values.port) || Number(values.port) > 65535)
      throw new Error('Expected port from 0 to 65535');
    const server = await startVizServer(positionals[0], {
      port: Number(values.port), watch: !values['no-watch'],
    });
    for (const signal of ['SIGTERM', 'SIGINT'])
      process.once(signal, () => server.close().catch(err => {
        console.error(err.message); process.exitCode = 1;
      }));
    console.log(values.json ? JSON.stringify({ url: server.url }) : server.url);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
