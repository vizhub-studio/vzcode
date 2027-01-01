# Standalone .viz preview (incubating in VZCode)

From a VZCode checkout after `npm ci`, start the preview without an account, browser window or editor:

```sh
npm run --silent viz:dev -- ./chart.viz --json
```

Read the single stdout line `{"url":"http://127.0.0.1:4173/<session>/"}` and navigate Playwright (headless or headed Chromium) to that exact URL. Use `page.frameLocator('iframe')` to wait for your chart's marks or text before taking a screenshot. The URL remains stable through reloads; its private path changes on restart. Startup validation and port errors go to stderr with a nonzero exit. A busy port is not silently changed; `--port 0` chooses an available one. Stop with Ctrl-C or SIGTERM.

**Edit loop.** Replace the input archive, ideally by writing a sibling file and renaming it over the original. The server validates and rebuilds it, then refreshes the frame. A bad replacement shows an error instead of stale output; the next valid save recovers at the same URL. This is a full-frame reload, not module HMR. Use `--no-watch` for a fixed snapshot. Nothing is extracted, installed, saved back, or served from the surrounding folder.

**Compatibility.** Same first-slice profile as VZCode's portable editor: schema-1 archive (the released codec’s schemaVersion 1) accepted by `@vizhub/viz-format@1.0.0`, root `index.html`, recorded v1 HTML mode and matching installed `@vizhub/runtime` version. Source text and archived CSVs are supported; binary assets, external dependencies, declared replay limitations and other runtime modes are rejected. Export support does not imply every archive is runnable. Use the runnable offline ZIP if that export better fits your project.

**Isolation.** Starting the command opts into running the preview; archive code runs only inside a credentialless, opaque-origin, sandboxed browser frame with restricted CSP, not in Node. Use a compatible Chromium browser. The HTTP listener is read-only, IPv4 loopback only, with an exact Host check and a random session path. Do not expose or forward it to a public network.

**Standalone.** The package does not import VZCode. In this folder, `npm ci`, `node cli.mjs ./chart.viz` and `npm test` work independently (Node 22.14+). VZCode consumes the common preview policy; the editor keeps its explicit Preview button and editable session. No npm release, separate repository, remote preview hosting, or dependency installer is part of this slice.
