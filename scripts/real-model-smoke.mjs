import { build, preview } from 'vite';
import { chromium } from 'playwright';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

function wav() {
  const sampleRate = 16_000;
  const samples = sampleRate;
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    data.writeInt16LE(
      Math.round(Math.sin((index / sampleRate) * Math.PI * 2 * 440) * 1200),
      44 + index * 2,
    );
  }
  return data;
}

await build({ mode: 'production', build: { outDir: 'dist-real' } });
const server = await preview({
  build: { outDir: 'dist-real' },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
});
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.setDefaultTimeout(600_000);

try {
  if (!process.argv.includes('--audio-only')) {
    await page.goto('http://127.0.0.1:4174/background-remover/');
    await page.selectOption('[data-backend]', 'wasm');
    await page.locator('[data-file-input]').setInputFiles({
      name: 'real-smoke.png',
      mimeType: 'image/png',
      buffer: png,
    });
    await page.getByRole('button', { name: 'Remove Background' }).click();
    await page.getByRole('heading', { name: 'Background removed locally' }).waitFor();
    console.log('REAL_BACKGROUND_RESULT=pass');
  }

  await page.goto('http://127.0.0.1:4174/audio-transcriber/');
  await page.selectOption('[data-backend]', 'wasm');
  await page.locator('[data-file-input]').setInputFiles({
    name: 'real-smoke.wav',
    mimeType: 'audio/wav',
    buffer: wav(),
  });
  await page.getByRole('button', { name: 'Transcribe Audio' }).click();
  await page.getByRole('heading', { name: 'Transcript ready' }).waitFor();
  console.log('REAL_AUDIO_RESULT=pass');
} catch (error) {
  const alert = await page
    .getByRole('alert')
    .textContent()
    .catch(() => null);
  console.error(`REAL_SMOKE_ERROR=${error instanceof Error ? error.message : String(error)}`);
  if (alert) console.error(`REAL_SMOKE_UI=${alert}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((resolveClose) => server.httpServer.close(resolveClose));
}
