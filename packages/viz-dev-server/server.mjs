import { randomUUID } from 'node:crypto';
import { readFileSync, watchFile, unwatchFile } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { compileArchive } from './archive.mjs';
import { portablePreviewCSP } from './policy.mjs';

const host = '127.0.0.1';
const client = readFileSync(new URL('./client.js', import.meta.url));
const shellCSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const frameCSP = portablePreviewCSP + "; sandbox allow-scripts; frame-ancestors 'self'";

export async function startVizServer(archive, { port = 4173, watch = true } = {}) {
  const path = resolve(archive);
  const prefix = '/' + randomUUID() + '/';
  let html, error, revision = 0, pending = false, compiling = false, closed = false;
  async function rebuild() {
    pending = true;
    if (compiling) return;
    compiling = true;
    try {
      while (pending && !closed) {
        pending = false;
        try {
          html = await compileArchive(path);
          error = null;
        } catch (cause) {
          html = null;
          error = cause.message || String(cause);
        }
        revision++;
      }
    } finally { compiling = false; }
  }
  if (watch) watchFile(path, { interval: 200, persistent: false }, rebuild);
  const stopWatch = () => { if (watch) unwatchFile(path, rebuild); };
  await rebuild();
  if (error) { stopWatch(); throw new Error(error); }

  const shell = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portable viz</title>' +
    '<style>body{margin:0}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}p{font:1rem system-ui;margin:1rem}</style></head>' +
    '<body' + (watch ? ' data-watch' : '') + '><p role="status">Loading preview…</p>' +
    '<iframe title="Visualization" hidden credentialless sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><script src="client.js"></script></body></html>';
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    function send(status, type, body) {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (req.headers.host !== host + ':' + server.address()?.port ||
        !req.url.startsWith(prefix)) return send(404, 'text/plain', 'Not found');
    if (req.method !== 'GET' && req.method !== 'HEAD')
      return send(405, 'text/plain', 'Read-only preview');
    switch (req.url.slice(prefix.length)) {
      case '':
        res.setHeader('Content-Security-Policy', shellCSP);
        return send(200, 'text/html', shell);
      case 'client.js': return send(200, 'text/javascript', client);
      case 'status': return send(200, 'application/json', JSON.stringify({ revision, error }));
      case 'preview':
        if (error) return send(422, 'text/plain', error);
        res.setHeader('Content-Security-Policy', frameCSP);
        return send(200, 'text/html', html);
      default: return send(404, 'text/plain', 'Not found');
    }
  });
  try {
    await new Promise((ok, fail) => {
      server.once('error', fail);
      server.listen(port, host, () => { server.off('error', fail); ok(); });
    });
  } catch (cause) { stopWatch(); throw cause; }
  let closing;
  return {
    url: 'http://' + host + ':' + server.address().port + prefix,
    close() {
      if (!closing) {
        closed = true;
        stopWatch();
        closing = new Promise((ok, fail) => server.close(err => err ? fail(err) : ok()));
        server.closeAllConnections();
      }
      return closing;
    },
  };
}
