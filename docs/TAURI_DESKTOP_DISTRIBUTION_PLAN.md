# Distribute VZCode desktop without changing the default editor

**Decision:** `npm install -g vzcode; vzcode .` continues to open the browser editor. A user who explicitly runs `vzcode . --desktop` should eventually get a native window on a supported machine, without installing Rust, building VZCode, or signing into VizHub. Browser and desktop must open the *same workspace* using the same editing and persistence code. The first implementation PR proves we can build native bundles in CI; it does **not** make them available to customers.

## Starting point

Reviewed [main at 591d971](https://github.com/vizhub-studio/vzcode/tree/591d97144ee5e5d9e3b1e7f5130e4508c8fbb81f):

- [CLI](../src/cli.ts) starts a Node workspace server on loopback (default port 3030), then opens the private browser URL. [The session protocol](SECURITY.md) exchanges the URL fragment for an HttpOnly cookie. `--browser`, `--no-open`, custom ports and directory selection already exist.
- `--desktop` exists, but finds only a locally built executable. It starts the same server and spawns the shell in the workspace directory **without passing the resolved port or authenticated bootstrap**. A successful build or visible window alone is not proof that the editor is connected to that workspace.
- [The npm manifest](../package.json) packages source and dist, not native executables. Its version is 4.9.0, while [Cargo](../src-tauri/Cargo.toml) and the [Tauri configuration](../src-tauri/tauri.conf.json) say 0.1.0. Tauri builds the frontend with `npm run build`, embeds `../dist`, and has no CSP configured. [Default main-window capabilities](../src-tauri/capabilities/default.json) include filesystem, dialog and window state. Audit effective permissions rather than assuming that plugin registration alone grants unrestricted access.
- [Existing CI](../.github/workflows/ci.yml) runs checks/server tests, builds and smoke-tests the packed npm CLI, and runs Chromium E2E on Ubuntu 24.04/Node 22. It does not build the native bundles. Keep those jobs intact.
- [Portable .viz documents (#1262)](https://github.com/vizhub-studio/vzcode/pull/1262) is a separate change. Directory workspaces and the native build slice do not depend on it. Once integrated, use its existing reader/writer and save semantics in desktop mode; do not build a second archive implementation.

## Implementation order

| Slice | Depends on | What proves it works |
| --- | --- | --- |
| T1. Official native build CI | Nothing | Downloadable test bundles for macOS, Windows and Linux without publishing |
| T2. Authenticated workspace in a native window | T1 for matrix verification | Packaged shell opens the requested workspace, edits persist, preview stays isolated, both processes exit cleanly |
| T3. Versioned, trusted release artifacts | T1 for dry runs; T2 for customer artifacts | A protected release matches the npm version and passes OS trust checks |
| T4. Packaged CLI desktop launch | T2 and T3 artifact contract; mock in parallel | Clean global npm install + explicit desktop flag works without a compiler |
| T5. Clean-machine qualification and user docs | T1–T4; #1262 only for archive claim | Each advertised target passes first run, repeat run, save and shutdown; publish a support matrix |

### T1: Add the official Tauri build to CI (next PR)

Add a sibling desktop workflow, not a replacement for existing CI. Use the official [Tauri GitHub Action](https://v2.tauri.app/distribute/pipelines/github/) pinned to a reviewed release commit, **in build-only mode**, omitting release ID/name/tag and publishing parameters. Trigger on PRs touching the workflow, native app, build inputs, frontend, manifests or locks, on matching main pushes, and manually. Don't make a path-filtered workflow a required gate for unrelated PRs. Use read-only repository permissions, normal pull-request events, and no signing, notarization, npm or release credentials.

| Build target | Runner and setup | Evidence |
| --- | --- | --- |
| macOS Intel + Apple Silicon | Supported macOS/Xcode runner with both Rust targets; build x86_64 and aarch64 separately, or a tested universal bundle | Compressed .app for each architecture (or universal); verify executable architectures and bundle layout |
| Windows x64 | Windows x64 runner with MSVC/build tools, selected Tauri bundler and WebView2 prerequisites | x64 installer (e.g. NSIS) plus launchable shell and required resources |
| Linux x64 | Pin a supported Ubuntu baseline (start with 22.04 if supported by the locks); install WebKitGTK 4.1 dev packages, appindicator, librsvg, patchelf and xdg-utils per the official recipe | AppImage, target architecture, documented minimum glibc/system requirements |

Use the repository's Node version, `npm ci`, a pinned compatible Rust toolchain and locked Cargo dependencies. Cache dependencies by lockfile/OS/architecture; don't reuse unsigned PR artifacts for releases. Set per-job timeouts (start at 45 minutes), cancel superseded PR runs and allow other platforms to finish if one fails. Verify the icon files, frontend assets and bundle entry point actually exist. Package bundles so executable permissions survive the artifact transfer. Upload distinct short-lived CI artifacts keyed by target and commit, recording file sizes and SHA-256 hashes. Fail if any expected file is absent. A target that cannot build is a reported blocker, not a silently skipped success.

**Acceptance:** A native-affecting PR produces the expected matrix artifacts, no GitHub Release/tag/npm version changes, and existing CI still passes. Only workflow and minimal build-input fixes needed to make a real bundle belong here; do not “fix” a failing build by disabling security checks, omitting the frontend, or changing browser defaults. CI artifacts are for developer inspection, **not** signed distribution. Headless build success does not establish GUI usability.

### T2: Connect and confine the actual desktop session

Keep the Node CLI as workspace/server owner and Tauri as its window. Use the actual chosen port (including `--port 0`) and existing session bootstrap. Hand the one-run credential to the child privately, for example through an inherited pipe; don't add it to arguments, persistent config or desktop logs. Keep the existing browser path unchanged. Avoid exposing native commands to the loopback editor unless needed: use a trusted shell and isolate authored previews/external content from privileged IPC. Review the defaults for filesystem/dialog and release devtools; remove unnecessary permissions, apply a scoped CSP and retain the existing workspace boundary. Do not loosen Origin or auth checks to get the shell to connect.

**Acceptance:** Open a disposable directory with spaces, preview a fixture, edit it, save and reopen from disk. Repeat with an alternate port and two distinct workspaces; session A must not acquire session B's access. Verify preview content does not inherit shell capabilities. Check window close, Ctrl+C, occupied port, missing shell and failed startup: errors are actionable; child and listener are cleaned up. Record which GUI checks were automated and which were manually witnessed on each platform. Standalone launch from Finder/Start without npm is a different product mode; if later needed, [evaluate a bundled server sidecar](https://v2.tauri.app/develop/sidecar/) rather than silently assuming system Node.

### T3: Produce trusted, version-matched releases

Use Tauri's [native distribution](https://v2.tauri.app/distribute/) and separate trusted-tag workflow. Derive/check npm, Cargo, Tauri bundle and artifact manifest versions from one release version. Build from the authorized tagged commit, not a PR upload. Stage as a draft; publish only after verification. Give publish access only to the release job/environment.

Sign and notarize the macOS Developer ID bundle and staple/validate it; sign and verify Windows executables/installers and document WebView2 requirements. Publish a tested Linux baseline with verified artifact provenance; an AppImage is not a promise that every Linux system is supported. Produce both normal native bundles/installers where useful and a **launchable** artifact per supported target for the npm path. Windows launcher must not start an interactive installer as though it were the editor. Retain app bundle metadata on macOS. Provide a signed release manifest binding version, target, filename, size and digest. Assign signing credentials, renewals, recovery and release verification to a maintainer before claiming platform support; never put private keys in PR jobs. Test missing-credential, missing-target and version-mismatch failures.

### T4: Resolve the exact native shell only on explicit opt-in

**Preferred VZCode-specific design:** on the first `--desktop` run, acquire the matching signed release artifact into a user-owned cache keyed by exact npm version, OS and architecture. Verify release metadata against a trusted publisher key, verify the artifact size/digest and native identity as appropriate, stage then atomically install. No arbitrary executable URLs, “latest” fallback, elevated privileges or postinstall downloads. Resolve release origin explicitly rather than depending on a historical repository URL in the npm manifest. A warm cache works offline. An npm upgrade selects the matching release; if assets are missing, keep browser mode usable.

Platform-specific npm `optionalDependencies` are a viable alternative with npm-managed version selection/integrity, but would normally download desktop payloads for people using VZCode as a library or in browser mode. A separately installed app avoids download logic, but would require a second install and version handshake. Native packaging is Tauri guidance; on-demand acquisition is **our recommendation**, not a Tauri requirement.

**Acceptance:** From a clean system with Node/npm but no Rust or source checkout, plain `vzcode .`, `--browser` and `--no-open` make **zero** requests for desktop assets. Explicit `--desktop` opens only the native window; failed verification, interrupted acquisition, unsupported OS/arch, missing dependencies or offline cold cache produce a specific error and suggest plain `vzcode .`. No silent mode switch. Test version changes, concurrent first launches and cache reuse via a fixture release service; document conflicting flags. Preserve source-checkout developer builds as an explicit development path, not a fallback to an unrelated binary.

### T5: Qualify and document what actually ships

Run the real pack/install/launch flow on clean representative macOS Intel/ARM, Windows x64 and Linux x64 systems. Verify browser compatibility, save/reopen and native window close, artifacts after quarantine/download, trust prompts and upgrade behavior. Only add `.viz` open/edit/save/reopen coverage once #1262 or its successor is present. Track unsupported targets and library/runtime prerequisites in the README. CI can test packaging, handoff and available webview automation; record manual GUI evidence where hosted runners cannot validate OS trust dialogs or the target desktop. A failing target stays off the support list until fixed.

No switch to desktop-by-default, npm publish, app-store submission, auto-update plugin, signing purchases, new public server exposure or release is part of this planning PR. npm upgrades own the npm-launched shell version; a standalone distribution and [Tauri updater](https://v2.tauri.app/plugin/updater/) would need a separate decision.

### Maintainer references

[Build pipeline](https://v2.tauri.app/distribute/pipelines/github/) · [macOS signing](https://v2.tauri.app/distribute/sign/macos/) · [Windows signing](https://v2.tauri.app/distribute/sign/windows/) · [Windows installers](https://v2.tauri.app/distribute/windows-installer/) · [AppImage compatibility](https://v2.tauri.app/distribute/appimage/) · [Capabilities](https://v2.tauri.app/security/capabilities/) · [CSP](https://v2.tauri.app/security/csp/)
