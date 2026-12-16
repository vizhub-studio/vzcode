import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '.workspace',
);
const accessUrl =
  '/#vzcode-token=development-only-e2e-token-please-change';
const editor = (page: Page) =>
  page
    .locator('.cm-content[contenteditable="true"]')
    .first();
const file = 'history-acceptance.txt';
const second = 'history-other.txt';

async function openFile(page: Page, name: string) {
  await page.locator('#files-icon').click();
  await page
    .locator('.file-or-directory')
    .filter({ hasText: name })
    .first()
    .click();
  await expect(editor(page)).toBeVisible();
}

async function readEditor(page: Page) {
  return editor(page)
    .locator('.cm-line')
    .evaluateAll((lines) =>
      lines
        .map((line) => {
          const clone = line.cloneNode(true) as HTMLElement;
          clone
            .querySelectorAll(
              '[aria-hidden="true"][data-presence-id]',
            )
            .forEach((node) => node.remove());
          return clone.textContent ?? '';
        })
        .join('\n'),
    );
}

// A fresh authorized socket provides a server snapshot independent of either
// editor. The browser cookie is established by the ordinary standalone UI.
async function readSnapshot(page: Page, name: string) {
  return page.evaluate(
    (fileName) =>
      new Promise<string>((resolve, reject) => {
        const socket = new WebSocket(
          (location.protocol === 'https:'
            ? 'wss:'
            : 'ws:') +
            '//' +
            location.host +
            '/ws',
        );
        const timer = setTimeout(() => {
          socket.close();
          reject(Error('snapshot timeout'));
        }, 10000);
        socket.onopen = () =>
          socket.send(
            JSON.stringify({
              a: 's',
              c: 'documents',
              d: '1',
            }),
          );
        socket.onmessage = ({ data }) => {
          const msg = JSON.parse(String(data));
          if (
            msg.a !== 's' ||
            msg.c !== 'documents' ||
            msg.d !== '1'
          )
            return;
          clearTimeout(timer);
          socket.close();
          const files = Object.values(
            msg.data?.data?.files ?? {},
          ) as { name: string; text: string }[];
          const match = files.find(
            (f) => f.name === fileName,
          );
          if (
            msg.error ||
            !match ||
            typeof match.text !== 'string'
          )
            reject(Error('snapshot unavailable'));
          else resolve(match.text);
        };
        socket.onerror = () => {
          clearTimeout(timer);
          reject(Error('snapshot socket error'));
        };
      }),
    name,
  );
}
async function checkpoint(
  a: Page,
  b: Page,
  expected: string,
  name = file,
) {
  await expect
    .poll(() => readEditor(a), { timeout: 20000 })
    .toBe(expected);
  await expect
    .poll(() => readEditor(b), { timeout: 20000 })
    .toBe(expected);
  await expect
    .poll(() => readSnapshot(a, name), { timeout: 20000 })
    .toBe(expected);
  await expect
    .poll(
      () =>
        fs.readFileSync(path.join(workspace, name), 'utf8'),
      { timeout: 20000 },
    )
    .toBe(expected);
}
async function insert(
  page: Page,
  where: 'Home' | 'End',
  text: string,
) {
  await editor(page).focus();
  await page.keyboard.press(where);
  await page.keyboard.insertText(text);
}
async function history(
  page: Page,
  action: 'undo' | 'redo',
) {
  await editor(page).focus();
  await page.keyboard.press(
    action === 'undo' ? 'Control+z' : 'Control+Shift+z',
  );
}

test('native browser history maps through remote Unicode edits and survives file switching', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const ca = await browser.newContext();
  const cb = await browser.newContext();
  const a = await ca.newPage();
  const b = await cb.newPage();
  const errors: string[] = [];
  for (const p of [a, b])
    p.on('pageerror', (error) =>
      errors.push(error.message),
    );
  try {
    for (const p of [a, b]) {
      await p.goto(accessUrl);
      await expect(
        p.locator('.connection-status'),
      ).toContainText('Connected', { timeout: 30000 });
      await openFile(p, file);
    }
    const initial = await readSnapshot(a, file);
    await checkpoint(a, b, initial);
    await insert(a, 'End', '😀A');
    await checkpoint(a, b, initial + '😀A');
    await insert(b, 'Home', '🇺🇳B');
    await checkpoint(a, b, '🇺🇳B' + initial + '😀A');
    await history(a, 'undo');
    await checkpoint(a, b, '🇺🇳B' + initial);
    await insert(b, 'Home', 'R');
    await checkpoint(a, b, 'R🇺🇳B' + initial);
    await openFile(a, second);
    await expect.poll(() => readEditor(a)).toBe('other');
    await openFile(a, file);
    await checkpoint(a, b, 'R🇺🇳B' + initial);
    await history(a, 'redo');
    await checkpoint(a, b, 'R🇺🇳B' + initial + '😀A');
    await history(a, 'undo');
    await checkpoint(a, b, 'R🇺🇳B' + initial);
    // Undo A must not remove B's independent contribution. An editor reload
    // also verifies server/disk persistence, not just optimistic state.
    await b.reload();
    await expect(
      b.locator('.connection-status'),
    ).toContainText('Connected');
    await openFile(b, file);
    await checkpoint(a, b, 'R🇺🇳B' + initial);
    expect(errors).toEqual([]);
  } finally {
    await ca.close();
    await cb.close();
  }
});

test('seeded keyboard edit/undo/redo cycles preserve disjoint remote edits', async ({
  browser,
}) => {
  test.setTimeout(240000);
  const ca = await browser.newContext();
  const cb = await browser.newContext();
  const a = await ca.newPage();
  const b = await cb.newPage();
  const errors: string[] = [];
  for (const p of [a, b])
    p.on('pageerror', (error) =>
      errors.push(error.message),
    );
  try {
    const name = 'history-stress.txt';
    for (const p of [a, b]) {
      await p.goto(accessUrl);
      await expect(
        p.locator('.connection-status'),
      ).toContainText('Connected', { timeout: 30000 });
      await openFile(p, name);
    }
    let expected = await readSnapshot(a, name);
    let seed = 0x73ad42ef;
    const tokens = ['A', '😀', '𐐷', 'é', '中', '🇺🇳'];
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return tokens[(seed >>> 0) % tokens.length];
    };
    for (let step = 0; step < 12; step++) {
      await test.step(
        'seed 0x73ad42ef cycle ' + step,
        async () => {
          const own = next(),
            remote = next();
          await insert(a, 'End', own);
          await checkpoint(a, b, expected + own, name);
          await insert(b, 'Home', remote);
          expected = remote + expected;
          await checkpoint(a, b, expected + own, name);
          await history(a, 'undo');
          await checkpoint(a, b, expected, name);
          if (step % 3 === 0) {
            await openFile(a, second);
            await openFile(a, name);
          }
          await history(a, 'redo');
          await checkpoint(a, b, expected + own, name);
          await history(a, 'undo');
          await checkpoint(a, b, expected, name);
        },
      );
    }
    expect(errors).toEqual([]);
  } finally {
    await ca.close();
    await cb.close();
  }
});
