import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

function wav(): Buffer {
  const samples = 1600;
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16000, 24);
  data.writeUInt32LE(32000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  return data;
}

test('keyboard tabs and image mock flow', async ({ page }) => {
  await page.goto('/');
  const first = page.getByRole('tab', { name: 'Remove Background' });
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Transcribe Audio' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Remove Background' }).click();
  await page
    .locator('[data-file-input]')
    .setInputFiles({ name: 'private-product.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByText('private-product.png')).toBeVisible();
  await page.getByRole('button', { name: 'Remove Background' }).click();
  await expect(page.getByText('Background removed locally')).toBeVisible();
  await expect(page.getByText('Refinement editor ready')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
  await page.getByRole('combobox', { name: 'Brush action' }).selectOption('restore');
  await page.getByRole('slider', { name: /Brush size/ }).fill('72');
  await page.getByRole('slider', { name: /Edge softness/ }).fill('50');
  await page.getByRole('combobox', { name: 'Zoom' }).selectOption('150');
  const canvas = page.getByRole('img', { name: 'Editable processed image preview' });
  await canvas.scrollIntoViewIfNeeded();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, canvasBox!.y + canvasBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    canvasBox!.x + canvasBox!.width * 0.6,
    canvasBox!.y + canvasBox!.height * 0.6,
  );
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo brush stroke' })).toBeEnabled();
  await canvas.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Undo brush stroke' })).toBeEnabled();
  await page.getByRole('button', { name: 'Undo brush stroke' }).click();
  await expect(page.getByRole('button', { name: 'Redo brush stroke' })).toBeEnabled();
  await page.getByRole('button', { name: 'Redo brush stroke' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(
    accessibility.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    ),
  ).toEqual([]);
});

test('audio mock flow and exports', async ({ page }) => {
  await page.goto('/audio-transcriber/');
  await page
    .locator('[data-file-input]')
    .setInputFiles({ name: 'lecture.wav', mimeType: 'audio/wav', buffer: wav() });
  await page.getByRole('button', { name: 'Transcribe Audio' }).click();
  await expect(page.getByRole('heading', { name: 'Transcript ready' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Seek to segment 1/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Playback speed' }).selectOption('1.5');
  const firstSegment = page.getByRole('textbox', { name: 'Transcript segment 1' });
  await firstSegment.fill('Your private test transcript is ready.');
  await firstSegment.evaluate((textarea: HTMLTextAreaElement) =>
    textarea.setSelectionRange(12, 12),
  );
  await page.getByRole('button', { name: 'Split at cursor' }).click();
  await expect(page.locator('[data-segment-index]')).toHaveCount(2);
  await page.getByRole('button', { name: 'Merge previous' }).nth(1).click();
  await expect(page.locator('[data-segment-index]')).toHaveCount(1);
  await page.locator('[data-audio-player]').evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 0.5;
    audio.dispatchEvent(new Event('timeupdate'));
  });
  await expect(page.locator('[data-segment-index]')).toHaveClass(/active/);
  await expect(page.getByRole('button', { name: 'Download TXT' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Download SRT' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Download VTT' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(
    accessibility.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    ),
  ).toEqual([]);
});

test('rejects multiple files truthfully', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-drop-zone]').evaluate((dropZone, base64) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'one.png', { type: 'image/png' }));
    transfer.items.add(new File([bytes], 'two.png', { type: 'image/png' }));
    dropZone.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }),
    );
  }, png.toString('base64'));
  await expect(
    page.getByRole('alert').getByText('MediaPolish AI currently processes one file at a time'),
  ).toBeVisible();
});
