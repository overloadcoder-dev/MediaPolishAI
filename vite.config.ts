import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';

function normalizeBase(value = '/'): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '/') return '/';
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`;
}

function deploymentPaths(siteUrl: string, base: string): Plugin {
  const siteRoot = new URL(siteUrl).href.replace(/\/+$/, '');
  const withBase = (path: string): string => {
    const absolutePath = `/${path}`;
    if (base !== '/' && absolutePath.startsWith(base)) return absolutePath;
    return `${base}${path}`;
  };

  return {
    name: 'deployment-paths',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html
          .replaceAll('https://example.com', siteRoot)
          .replace(/\b(href|src)="\/(?!\/)([^"]*)"/g, (_match, attribute, path: string) => {
            return `${attribute}="${withBase(path)}"`;
          });
      },
    },
    async writeBundle(options) {
      const outputDirectory = resolve(import.meta.dirname, options.dir ?? 'dist');
      const manifestPath = resolve(outputDirectory, 'manifest.webmanifest');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
        start_url?: string;
        scope?: string;
        icons?: Array<{ src: string }>;
      };
      manifest.start_url = base;
      manifest.scope = base;
      for (const icon of manifest.icons ?? []) {
        icon.src = withBase(icon.src.replace(/^\/+/, ''));
      }
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

      for (const file of ['robots.txt', 'sitemap.xml']) {
        const path = resolve(outputDirectory, file);
        const contents = await readFile(path, 'utf8');
        await writeFile(path, contents.replaceAll('https://example.com', siteRoot));
      }
      await writeFile(resolve(outputDirectory, '.nojekyll'), '');
    },
  };
}

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, import.meta.dirname, '');
  const base = normalizeBase(environment.VITE_BASE_PATH);
  const siteUrl = environment.VITE_SITE_URL || 'https://example.com/';

  return {
    base,
    plugins: [tailwindcss(), deploymentPaths(siteUrl, base)],
    build: {
      rollupOptions: {
        input: {
          home: resolve(import.meta.dirname, 'index.html'),
          backgroundRemover: resolve(import.meta.dirname, 'background-remover/index.html'),
          audioTranscriber: resolve(import.meta.dirname, 'audio-transcriber/index.html'),
          privacy: resolve(import.meta.dirname, 'privacy/index.html'),
          terms: resolve(import.meta.dirname, 'terms/index.html'),
          about: resolve(import.meta.dirname, 'about/index.html'),
          notFound: resolve(import.meta.dirname, '404.html'),
        },
      },
    },
  };
});
