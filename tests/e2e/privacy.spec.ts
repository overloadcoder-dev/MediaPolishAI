import { expect, test } from '@playwright/test';

const uniqueName = 'never-send-MP-93f7.png';
const uniqueMarker = 'MEDIAPOLISH_PRIVATE_BYTES_93f7';
const png = Buffer.concat([
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
  Buffer.from(uniqueMarker),
]);

test('private fixture data never enters network requests', async ({ page }) => {
  const leaks: string[] = [];
  page.on('request', (request) => {
    const material = [
      request.url(),
      JSON.stringify(request.headers()),
      request.postData() ?? '',
    ].join('\n');
    if (
      material.includes(uniqueName) ||
      material.includes(uniqueMarker) ||
      material.includes('Your private test transcript is ready.')
    )
      leaks.push(request.url());
  });
  await page.goto('/');
  await page
    .locator('[data-file-input]')
    .setInputFiles({ name: uniqueName, mimeType: 'image/png', buffer: png });
  await expect(page.getByText(uniqueName)).toBeVisible();
  expect(leaks).toEqual([]);
});
