import { test, expect } from '@playwright/test';

test('presence plugins validate, deduplicate, coalesce, and clean up in real CodeMirror views', async ({
  page,
}) => {
  await page.goto(
    '/#vzcode-token=development-only-e2e-token-please-change',
  );
  const result = await page.evaluate(async () => {
    const modulePath = '/e2e/presenceHarness.ts';
    const { runPresenceHarness } = await import(modulePath);
    return runPresenceHarness();
  });
  expect(result.submissions).toBeGreaterThan(5);
});
