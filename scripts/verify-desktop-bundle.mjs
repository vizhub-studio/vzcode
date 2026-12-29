// Checks one native build and packs it as a CI artifact. These bundles
// are unsigned and for developer inspection only.
//
// Usage: node scripts/verify-desktop-bundle.mjs <rust-target> <out-dir>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Reads the format and processor from an executable's own header. */
export function executableKind(bytes) {
  if (bytes.length < 64) return 'unknown';
  if (bytes.readUInt32BE(0) === 0x7f454c46) {
    const machine = bytes.readUInt16LE(18);
    return (
      { 0x3e: 'elf-x86_64', 0xb7: 'elf-aarch64' }[
        machine
      ] ?? 'unknown'
    );
  }
  if (bytes.readUInt32LE(0) === 0xfeedfacf) {
    const cpu = bytes.readUInt32LE(4);
    return (
      {
        0x01000007: 'macho-x86_64',
        0x0100000c: 'macho-aarch64',
      }[cpu] ?? 'unknown'
    );
  }
  if (bytes.toString('latin1', 0, 2) === 'MZ') {
    const header = bytes.readUInt32LE(0x3c);
    if (
      header + 6 <= bytes.length &&
      bytes.toString('latin1', header, header + 4) ===
        'PE\0\0'
    ) {
      const machine = bytes.readUInt16LE(header + 4);
      return (
        { 0x8664: 'pe-x86_64', 0xaa64: 'pe-aarch64' }[
          machine
        ] ?? 'unknown'
      );
    }
  }
  return 'unknown';
}

/** The newest glibc symbol version named in a Linux executable. */
export function minimumGlibc(bytes) {
  const versions = [
    ...bytes
      .toString('latin1')
      .matchAll(/GLIBC_(\d+)\.(\d+)/g),
  ].map((match) => [Number(match[1]), Number(match[2])]);
  versions.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return versions.at(-1)?.join('.') ?? null;
}

const TARGETS = {
  'aarch64-apple-darwin': {
    kind: 'macho-aarch64',
    executable: 'vzcode',
    bundle: ['macos', /\.app$/],
  },
  'x86_64-apple-darwin': {
    kind: 'macho-x86_64',
    executable: 'vzcode',
    bundle: ['macos', /\.app$/],
  },
  'x86_64-pc-windows-msvc': {
    kind: 'pe-x86_64',
    executable: 'vzcode.exe',
    bundle: ['nsis', /-setup\.exe$/],
  },
  'x86_64-unknown-linux-gnu': {
    kind: 'elf-x86_64',
    executable: 'vzcode',
    bundle: ['appimage', /\.AppImage$/],
  },
};

function checkExecutable(file, kind, frontendAssets) {
  assert.ok(fs.existsSync(file), 'Missing ' + file);
  const bytes = fs.readFileSync(file);
  assert.equal(executableKind(bytes), kind, file);
  // Tauri embeds the start page, with its paths, in the executable.
  // The editor itself comes from the CLI's server.
  for (const asset of frontendAssets) {
    assert.ok(
      bytes.includes(asset),
      file + ' does not embed the start page file ' + asset,
    );
  }
  return bytes;
}

function verify(target, outDir) {
  const spec = TARGETS[target];
  assert.ok(spec, 'Unsupported target: ' + target);
  const release = path.join(
    root,
    'src-tauri',
    'target',
    target,
    'release',
  );

  const html = fs.readFileSync(
    path.join(root, 'src-tauri', 'shell', 'index.html'),
    'utf8',
  );
  const frontendAssets = [
    ...html.matchAll(/(?:src|href)="(\/[^"]+)"/g),
  ].map((match) => match[1]);
  assert.ok(
    frontendAssets.length,
    'The start page has no asset to look for',
  );

  const executable = path.join(release, spec.executable);
  const bytes = checkExecutable(
    executable,
    spec.kind,
    frontendAssets,
  );

  const [folder, pattern] = spec.bundle;
  const bundleDir = path.join(release, 'bundle', folder);
  const bundles = fs
    .readdirSync(bundleDir)
    .filter((name) => pattern.test(name));
  assert.equal(
    bundles.length,
    1,
    'Expected one bundle in ' +
      bundleDir +
      ', found: ' +
      bundles.join(', '),
  );
  const bundle = path.join(bundleDir, bundles[0]);

  fs.mkdirSync(outDir, { recursive: true });
  const files = [];
  const add = (name) => {
    const data = fs.readFileSync(path.join(outDir, name));
    files.push({
      name,
      bytes: data.length,
      sha256: createHash('sha256')
        .update(data)
        .digest('hex'),
    });
  };
  // GitHub artifacts drop file permissions; tar keeps them.
  const pack = (name) => {
    execFileSync('tar', [
      '-czf',
      path.join(outDir, name),
      '-C',
      bundleDir,
      bundles[0],
    ]);
    add(name);
  };
  const manifest = {
    target,
    commit: process.env.GITHUB_SHA ?? null,
    signed: false,
  };

  if (folder === 'macos') {
    checkExecutable(
      path.join(bundle, 'Contents', 'MacOS', 'vzcode'),
      spec.kind,
      frontendAssets,
    );
    for (const file of [
      'Info.plist',
      'Resources/icon.icns',
    ]) {
      assert.ok(
        fs.existsSync(path.join(bundle, 'Contents', file)),
        'The app is missing Contents/' + file,
      );
    }
    pack('vzcode-' + target + '.app.tar.gz');
  } else if (folder === 'appimage') {
    assert.equal(
      executableKind(fs.readFileSync(bundle)),
      spec.kind,
    );
    assert.ok(
      fs.statSync(bundle).mode & 0o100,
      'The AppImage is not executable',
    );
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), 'vzcode-appimage-'),
    );
    try {
      execFileSync(bundle, ['--appimage-extract'], {
        cwd: tmp,
        stdio: 'ignore',
      });
      checkExecutable(
        path.join(tmp, 'squashfs-root/usr/bin/vzcode'),
        spec.kind,
        frontendAssets,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    manifest.minimumGlibc = minimumGlibc(bytes);
    pack('vzcode-' + target + '.AppImage.tar.gz');
  } else {
    // The installer stub may be 32-bit; the shell inside is not.
    assert.equal(
      fs.readFileSync(bundle).toString('latin1', 0, 2),
      'MZ',
    );
    for (const [from, name] of [
      [bundle, 'vzcode-' + target + '-setup.exe'],
      [executable, 'vzcode-' + target + '.exe'],
    ]) {
      fs.copyFileSync(from, path.join(outDir, name));
      add(name);
    }
  }

  manifest.files = files;
  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
  console.log(JSON.stringify(manifest, null, 2));
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    fileURLToPath(import.meta.url)
) {
  const [target, outDir] = process.argv.slice(2);
  assert.ok(
    target && outDir,
    'Usage: verify-desktop-bundle.mjs <rust-target> <out-dir>',
  );
  verify(target, path.resolve(outDir));
}
