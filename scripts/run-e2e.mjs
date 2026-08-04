import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { build, preview } from 'vite';

await build({ mode: 'test', build: { outDir: 'dist-e2e' } });
const server = await preview({
  build: { outDir: 'dist-e2e' },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
});

const cli = resolve('node_modules/@playwright/test/cli.js');
const child = spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], {
  stdio: 'inherit',
});

const exitCode = await new Promise((resolveExit) => {
  child.once('exit', (code) => resolveExit(code ?? 1));
});

await new Promise((resolveClose) => server.httpServer.close(resolveClose));
process.exitCode = exitCode;
