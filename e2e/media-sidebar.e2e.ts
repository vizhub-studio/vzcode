import { test, expect } from '@playwright/test';

const fixture = '/e2e/media-fixture.html';
const png = {
  name: 'mark.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/abcAAAAASUVORK5CYII=',
    'base64',
  ),
};
const src = {
  name: 'notes.txt',
  mimeType: 'text/plain',
  buffer: Buffer.from('plain text'),
};
const audio = {
  name: 'sound.wav',
  mimeType: 'audio/wav',
  buffer: Buffer.from([0, 1, 2]),
};
const video = {
  name: 'clip.webm',
  mimeType: 'video/webm',
  buffer: Buffer.from([3, 4, 5]),
};
const uploads = (page: any) =>
  page.getByLabel('Files to upload');
test('picker preserves OT boundary, versions and private media metadata across clients', async ({
  page,
  context,
}) => {
  await page.goto(fixture);
  const other = await context.newPage();
  await other.goto(fixture);
  await uploads(page).setInputFiles([
    png,
    src,
    audio,
    video,
  ]);
  for (const f of [png, audio, video])
    await expect(
      other.getByRole('button', {
        name: f.name,
        exact: true,
      }),
    ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).mediaTest.writes),
    )
    .toEqual({ 'notes.txt': 'plain text' });
  expect(
    await page.evaluate(() =>
      (window as any).mediaTest.log.slice().sort(),
    ),
  ).toEqual([
    'upload:clip.webm:true',
    'upload:mark.png:true',
    'upload:sound.wav:true',
  ]);
  await uploads(page).setInputFiles(png);
  await expect(page.getByRole('alert')).toContainText(
    'Already exists',
  );
  await page
    .getByLabel('Replacement for mark.png')
    .setInputFiles({ ...png, buffer: Buffer.from([8]) });
  await expect(
    other.getByText('image/png · 1 B'),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'mark.png', exact: true })
    .click();
  await expect(
    page.getByRole('dialog').getByRole('img'),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).mediaTest.disposed(),
      ),
    )
    .toBe(1);
  await page.reload();
  await expect(
    page.getByRole('button', {
      name: 'mark.png',
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Delete mark.png' })
    .click();
  await page
    .getByRole('button', { name: 'Confirm delete' })
    .click();
  await expect(
    other.getByRole('button', {
      name: 'mark.png',
      exact: true,
    }),
  ).toHaveCount(0);
});
test('denied drop, read-only picker and cancel never write source', async ({
  page,
}) => {
  await page.goto(fixture + '?deny');
  await page.locator('.vz-file-imports').evaluate((el) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(
      new File([new Uint8Array([1])], 'denied.png', {
        type: 'image/png',
      }),
    );
    el.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer,
      }),
    );
  });
  await expect(page.getByRole('alert')).toContainText(
    'Permission denied',
  );
  expect(
    await page.evaluate(
      () => (window as any).mediaTest.writes,
    ),
  ).toEqual({});
  await page.goto(fixture + '?slow');
  await uploads(page).setInputFiles(png);
  await page
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText(
    'Cancelled',
  );
  await page
    .getByRole('button', { name: 'Retry', exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: 'mark.png',
      exact: true,
    }),
  ).toBeVisible();
  await page.evaluate(() =>
    (window as any).mediaTest.setState('read-only'),
  );
  await expect(
    page.getByRole('button', { name: 'Upload files' }),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      () => (window as any).mediaTest.writes,
    ),
  ).toEqual({});
});
test('standalone PNG remains exact raw base64; SVG stays editable; unknown binary rejected', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(fixture + '?standalone');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  await uploads(page).setInputFiles([
    png,
    {
      name: 'icon.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(svg),
    },
    {
      name: 'blob.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from([255]),
    },
  ]);
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).mediaTest.writes),
    )
    .toEqual({
      'mark.png': png.buffer.toString('base64'),
      'icon.svg': svg,
    });
  await expect(page.getByRole('alert')).toContainText(
    'Unsupported',
  );
});
