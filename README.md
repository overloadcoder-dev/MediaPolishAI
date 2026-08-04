# MediaPolish AI

MediaPolish AI is a static, privacy-focused collection of browser AI media tools. The first release removes image backgrounds and transcribes audio without an application backend, account, database, upload API, proxy, serverless function, or cloud inference API.

Selected files remain in browser memory and local Blob/object URLs. The browser separately downloads AI model files after an explicit user action. Page assets, model files, and configured advertising can still make ordinary network requests.

## Technology

- Semantic multi-page HTML generated as static Vite output
- Strict vanilla TypeScript and locally compiled Tailwind CSS 4
- `@huggingface/transformers` 4.2.0 in a Web Worker
- Native Canvas, `createImageBitmap`, Web Audio, and `OfflineAudioContext`
- WebGPU acceleration with a single WebAssembly fallback attempt
- Vitest, Playwright, and axe-core

Vite and TypeScript keep the static deployment small while providing multi-page builds, dynamic worker chunks, and compile-time checks without a client framework. The AI dependency is part of the worker chunk and the worker is created only when processing starts.

## Quick start

Requirements: current Node.js LTS and npm.

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
```

Open the Vite URL. Production commands:

```powershell
npm.cmd run build
npm.cmd run preview
```

Vite emits `dist/index.html`, directory-based tool/content pages, `404.html`, static crawl files, icons, and header examples. A host must preserve directory `index.html` routing for trailing-slash URLs.

## Privacy architecture

1. Selection does not start processing. The UI validates one file and creates only a local preview.
2. Explicit activation creates the worker and transfers an image buffer or resampled audio buffer.
3. Transformers.js downloads the chosen model independently and uses the browser Cache API.
4. Inference runs in the worker. Results return through transferable buffers or structured text.
5. Exports are created with Canvas or Blob APIs on the device.
6. Cancel terminates the worker. Reset revokes tracked object URLs and drops media/result references.

The application never calls `fetch` with a user file, does not create `FormData`, does not place private material in a URL, and stores only theme/backend preferences in localStorage. No service worker is registered. Advertising code receives no application state.

This architecture is not a live network scanner and cannot guarantee a browser implementation is perfect. The Playwright privacy test intercepts requests and fails if a unique fixture filename, content marker, or transcript marker appears in a URL, headers, or body.

## Models and licenses

| Tool               | Model ID                      | Task                           | License recorded by model source                                               | WebGPU | WASM |
| ------------------ | ----------------------------- | ------------------------------ | ------------------------------------------------------------------------------ | ------ | ---- |
| Background remover | `onnx-community/ormbg-ONNX`   | `background-removal`           | Apache-2.0                                                                     | `fp16` | `q8` |
| Audio transcriber  | `onnx-community/whisper-tiny` | `automatic-speech-recognition` | Apache-2.0 base model (`openai/whisper-tiny`); ONNX conversion links that base | `fp16` | `q4` |

The installed Transformers.js 4.2.0 types expose both tasks plus Whisper's `chunk_length_s`, `stride_length_s`, and `return_timestamps` options. The transcriber uses 30-second chunks, a 5-second stride, mono 16 kHz samples, and optional timestamp chunks. Model repositories contain configuration, tokenizer/processor files, and dtype-specific ONNX weights selected by Transformers.js.

The model sources should be rechecked before dependency/model upgrades. Do not replace ORMBG with BRIA RMBG-1.4 without a suitable commercial license.

## Backend behavior

`Automatic` and `Prefer WebGPU` first require a secure context, `navigator.gpu`, and a GPU adapter. The worker then attempts actual WebGPU pipeline initialization. Only a successful pipeline reports “WebGPU active.” A failed attempt is disposed and retried once with WASM. `Force WASM` skips WebGPU. The active pipeline is a per-tool singleton; changing tools, cancelling, releasing a model, or an unrecoverable error terminates/releases it.

WebGPU uses `fp16`. WASM uses `q8` for ORMBG and `q4` for Whisper. These are centralized in `src/config/models.config.ts`. A real Chromium/WASM smoke test found the Whisper `q8` decoder graph incompatible with the installed ONNX Runtime build (`TransposeDQWeightsForMatMulNBits` reported a missing scale); Transformers.js model-registry probing confirmed `q4` is published for every required Whisper session, and the safer published variant is used instead. If a model repository changes its available weights, initialization can fail and the configuration must be verified again rather than guessed at runtime.

## Model progress and caching

The worker forwards the Transformers.js `progress_callback`. Per-file loaded/total bytes are aggregated only when every known file has a trustworthy positive total. Otherwise the UI displays an indeterminate progress bar and a named phase. It never creates an elapsed-time percentage.

Transformers.js uses browser cache for remote model files. Later runs usually reuse that data while the browser retains it; cache storage can be cleared or evicted. Storage settings show `navigator.storage.estimate()` when supported. Cache clearing inspects Cache API entries and deletes only requests beginning with the two configured model repository prefixes.

Expected external model hosts are:

- `huggingface.co` and subdomains used for repository metadata/resolution
- `cdn-lfs.hf.co` and other `*.hf.co` file delivery hosts
- `cas-bridge.xethub.hf.co` when Hugging Face resolves large files through Xet

Inspect actual production requests after any model or Transformers.js upgrade and narrow/update CSP accordingly. If AdSense is enabled, add the current Google hosts required by its official integration documentation; do not copy a broad `connect-src *` policy.

## Inputs and safeguards

Background removal accepts one JPEG, PNG, or still WebP, up to 20 MB and 25 megapixels. Validation checks extension, MIME type, magic bytes, and real image decoding. SVG, PDF, TIFF, HEIC, GIF, corrupt images, and mismatched signatures are rejected. Final export uses the pipeline output dimensions; confirm preservation for representative images during real-model smoke testing.

Audio transcription accepts one browser-decodable WAV, MP3, M4A/AAC, OGG, WebM audio, or FLAC candidate up to 50 MB and 20 minutes. The browser codec—not the extension—determines support. Files over 10 minutes show a performance warning. Decoded audio is resampled to mono 16 kHz. Product limits reduce risk but do not guarantee that low-memory devices will succeed.

## Exports

- Image: brush-refined transparent or composited PNG, WebP, and solid-background JPEG
- Transcript: synchronized segment editing, playback-speed controls, copyable text, TXT, SRT, and WebVTT when ordered timestamp chunks exist

Filenames are normalized, stripped of unsafe path/HTML characters, length-limited, and given clear suffixes. JPEG export remains disabled for transparent output.

## Advertising

The app works with no advertising IDs. With ads disabled, fixed-size development placeholders marked “Advertisement” reserve layout space. Slots exist only below the complete model/status card and below all result actions, separated by a divider and at least 32 CSS pixels. They never receive private state.

Set public Vite variables in `.env`:

```text
VITE_ENABLE_ADS=true
VITE_ADSENSE_CLIENT_ID=ca-pub-...
VITE_ADSENSE_MODEL_SLOT_ID=...
VITE_ADSENSE_RESULT_SLOT_ID=...
```

The current project deliberately does not load the AdSense script automatically. A production publisher must add a policy-compatible loader, current CSP hosts, and consent handling required for deployment regions. Frontend environment variables are public; never put secrets or API keys in them.

## Quality commands

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run format:check
npm.cmd run test
npm.cmd run test:coverage
npm.cmd run build
npm.cmd run test:e2e
npm.cmd run test:a11y
npm.cmd run test:real
npm.cmd run models:dtypes
npm.cmd run verify
```

Browser tests build with `.env.test`, which enables deterministic worker output and avoids large model downloads in CI. CI mock coverage is not proof of real model compatibility.

### Real-model smoke test

1. Run `npm run test:real` for the automated headless forced-WASM smoke, or ensure `VITE_AI_MOCK_MODE=false`, start `npm run dev`, and use HTTPS or localhost for a headed test.
2. In current Chrome or Edge, process a small portrait/product PNG on Automatic. Confirm WebGPU active, transparent pixels, original/result dimensions, all exports, cancellation, reset, and no media request in DevTools Network.
3. Release the model, select Force WASM, and repeat.
4. Transcribe a short, consented WAV containing known multilingual speech. Confirm synchronized seeking, segment split/merge, playback speed, TXT/SRT/VTT, cancellation, and memory cleanup.
5. Repeat basic WASM workflows in current Firefox and Safari where available.
6. Test a physical mobile browser or simulator. Record processing time, memory failures, codec support, and touch/reflow issues.
7. Clear known models, go offline, and confirm the not-cached message. Reconnect, download once, then retest cached behavior offline where the browser permits it.

Do not run full model downloads on every CI job.

## Static deployment and security headers

Set `VITE_SITE_URL` to the full deployed site URL and `VITE_BASE_PATH` to its root-relative path before release. The production build rewrites HTML canonicals, JSON-LD, internal links, the manifest, `robots.txt`, and `sitemap.xml` from those values.

### Netlify

Set build command `npm run build`, publish directory `dist`, and deploy. `public/_headers` is copied into `dist` and Netlify applies it. Confirm trailing-slash pages and a real 404 response.

### Cloudflare Pages

Set build command `npm run build`, output directory `dist`. Pages supports `_headers` with platform-specific limitations; verify every header in a deployed response.

### Vercel

Set framework preset Vite, build command `npm run build`, output `dist`. `vercel.json` supplies trailing-slash routing and equivalent headers. Verify Vercel's current configuration schema before changing route rules.

### GitHub Pages

`.github/workflows/deploy.yml` builds and deploys this repository to `https://overloadcoder-dev.github.io/MediaPolishAI/` on pushes to `main` or a manual run. In the repository's **Settings → Pages**, choose **GitHub Actions** as the source. The workflow verifies the `/MediaPolishAI/` navigation, canonical origin, manifest, crawler files, and `.nojekyll` before uploading `dist`.

Project sites use a repository subpath, so `VITE_BASE_PATH=/MediaPolishAI/` is required. GitHub Pages does not apply `public/_headers`; security headers need a fronting CDN/proxy or a different host. Its custom 404 behavior and directory routing should be tested on the deployed site.

The supplied policy includes CSP, `nosniff`, strict referrer policy, disabled camera/microphone/geolocation and other unused permissions, `frame-ancestors 'none'`, and HSTS. HSTS is for production HTTPS only. Cross-origin isolation is intentionally omitted to avoid unverified incompatibility with model delivery and advertising.

## SEO and static routes

Indexable routes are `/`, `/background-remover/`, `/audio-transcriber/`, `/privacy/`, `/terms/`, and `/about/`. Each is static HTML with a unique title, description, canonical, social metadata, one H1, visible content, and internal links. Tool pages include accurate `WebApplication` and `BreadcrumbList` JSON-LD. The 404 page is `noindex` and excluded from the sitemap. The manifest supplies basic browser metadata only and is not a PWA/offline claim.

The included social SVG is a placeholder design; replace it with a production 1200×630 image and update the path if the target social platform does not accept SVG previews.

## Troubleshooting and known limitations

- WebGPU availability does not guarantee model initialization. Force WASM if the fallback message is not enough to recover.
- Browser model caches can be evicted; storage estimates are approximate.
- Browser audio codec support differs. WAV or MP3 is the most portable fallback.
- Large media can exceed memory below configured limits. Try a shorter or lower-bitrate file or smaller image.
- ORMBG can miss fine/transparent detail. Whisper Tiny can mishear noise, overlap, names, and technical terms.
- Model CSP hosts and dtype files can change upstream and need release-time verification.
- Production AdSense script/consent integration is intentionally incomplete until real publisher IDs and deployment regions exist.
- Real-model browser inference is not suitable for routine CI and must be recorded separately from mock test results.

## Deliberately postponed

Batch processing, ZIPs, video, microphone recording, diarization, summarization, translation, accounts, sync/history, specialized hair-detail brushes, generated backgrounds, HEIC conversion, FFmpeg WASM, installable/offline PWA behavior, result-sharing URLs, and cross-session media storage are future possibilities—not nonfunctional buttons.
