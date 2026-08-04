import { limits } from '../config/limits.config';
import { models, type BackendPreference, type Tool } from '../config/models.config';
import { StateMachine } from '../app/state-machine';
import { decodeAudio } from '../services/audio-decoder';
import { detectWebGpu } from '../services/capability-detector';
import { downloadBlob } from '../services/export-service';
import {
  getImageDimensions,
  validateAudioFile,
  validateImageSignature,
} from '../services/file-validation';
import { clearKnownModelCaches, estimateStorage } from '../services/model-cache';
import { formatBytes, formatDuration } from '../utils/format';
import { ObjectUrlManager } from '../utils/object-url-manager';
import { outputFilename } from '../utils/safe-filename';
import { toSrt, toVtt, type TranscriptChunk } from '../utils/subtitle-formatters';
import { SynchronizedTranscriptEditor } from '../tools/audio-transcriber/transcript-editor';
import { BrushEditor, type BrushMode } from '../tools/background-remover/brush-editor';
import { WorkerClient } from '../workers/worker-client';
import type { WorkerResponse } from '../workers/worker-messages';
import { renderAdSlot } from './ad-slot';
import { aggregateProgress } from './model-progress';
import { setBackendStatus } from './site-chrome';

type Selected = {
  file: File;
  tool: Tool;
  url?: string;
  width?: number;
  height?: number;
  duration?: number;
  samples?: Float32Array;
};

const languages = [
  'Auto Detect',
  'English',
  'Malay',
  'Mandarin Chinese',
  'Spanish',
  'French',
  'German',
  'Japanese',
  'Korean',
  'Indonesian',
  'Tamil',
];

export class WorkspaceController {
  private tool: Tool;
  private selected: Selected | null = null;
  private state = new StateMachine();
  private urls = new ObjectUrlManager();
  private worker = new WorkerClient();
  private operationId = '';
  private progress = new Map<string, { loaded?: number; total?: number }>();
  private resultBlob: Blob | null = null;
  private brushEditor: BrushEditor | null = null;
  private transcriptEditor: SynchronizedTranscriptEditor | null = null;
  private startedAt = 0;
  private timer = 0;

  constructor(private root: HTMLElement) {
    this.tool = root.dataset.initialTool === 'audio' ? 'audio' : 'background';
    this.render();
    this.bind();
    void this.checkHardware();
    this.worker.subscribe((message) => this.onWorkerMessage(message));
  }

  private render(): void {
    this.root.innerHTML = `<section class="workspace" aria-labelledby="workspace-title">
      <div class="workspace-top"><div class="tabs" role="tablist" aria-label="AI tools">
        <button class="tab" role="tab" id="tab-background" aria-controls="tool-panel" aria-selected="${this.tool === 'background'}" data-tool="background">Remove Background</button>
        <button class="tab" role="tab" id="tab-audio" aria-controls="tool-panel" aria-selected="${this.tool === 'audio'}" data-tool="audio">Transcribe Audio</button>
      </div><span class="privacy-pill">● Files stay on this device</span></div>
      <div class="workspace-body" id="tool-panel" role="tabpanel" aria-labelledby="tab-${this.tool}">
        <div class="input-panel"><h2 id="workspace-title">${this.tool === 'background' ? 'Remove an image background' : 'Transcribe an audio file'}</h2>
          <p class="muted">${this.tool === 'background' ? 'Choose one JPEG, PNG, or still WebP up to 20 MB.' : 'Choose one common audio file up to 50 MB and 20 minutes. Codec support varies by browser.'}</p>
          <div class="drop-zone" data-drop-zone role="button" tabindex="0" aria-describedby="drop-help"><div class="drop-icon" aria-hidden="true">＋</div><strong>${this.tool === 'background' ? 'Choose an image' : 'Choose audio'}</strong><span class="muted">or drop one file here</span><span id="drop-help" class="sr-only">Press Enter or Space to open the file picker.</span></div>
          <input class="sr-only" data-file-input type="file" aria-label="${this.tool === 'background' ? 'Choose an image file' : 'Choose an audio file'}" accept="${this.tool === 'background' ? 'image/jpeg,image/png,image/webp' : 'audio/*,.wav,.mp3,.m4a,.aac,.ogg,.webm,.flac'}">
          <div data-selection></div>
        </div>
        <aside class="status-panel" aria-label="Processing status"><h2>Local AI status</h2><p data-local-status><span class="status-dot"></span>AI model not loaded</p>
          <label class="field"><span>Processing backend</span><select data-backend><option value="auto">Automatic</option><option value="webgpu">Prefer WebGPU</option><option value="wasm">Force WASM</option></select></label>
          <p class="muted" data-hardware>Checking hardware…</p><div data-status-detail><p class="muted">The model starts downloading only after you choose a valid file and press the action button.</p></div>
          <details><summary>Model storage settings</summary><p class="muted" data-storage>Checking site storage…</p><button class="button danger" type="button" data-clear-cache>Clear downloaded AI models</button><button class="button" type="button" data-release>Release AI model</button></details>
          <details><summary>How local processing works</summary><p class="muted">Your media remains in browser memory. Model files download separately and may remain in browser cache. Page assets and configured advertisements can make normal network requests.</p></details>
        </aside>
      </div><div class="sr-only" aria-live="polite" aria-atomic="true" data-live></div>
    </section>`;
    const preference = localStorage.getItem('mediapolish-backend') as BackendPreference | null;
    this.root.querySelector<HTMLSelectElement>('[data-backend]')!.value = preference ?? 'auto';
    void this.updateStorage();
  }

  private bind(): void {
    this.root
      .querySelectorAll<HTMLButtonElement>('[data-tool]')
      .forEach((tab) =>
        tab.addEventListener('click', () => this.switchTool(tab.dataset.tool as Tool)),
      );
    this.root.querySelector('[role="tablist"]')?.addEventListener('keydown', (event) => {
      if (!(event instanceof KeyboardEvent) || !['ArrowLeft', 'ArrowRight'].includes(event.key))
        return;
      event.preventDefault();
      const next: Tool = this.tool === 'background' ? 'audio' : 'background';
      this.switchTool(next);
      this.root.querySelector<HTMLButtonElement>(`[data-tool="${next}"]`)?.focus();
    });
    const drop = this.root.querySelector<HTMLElement>('[data-drop-zone]')!;
    const input = this.root.querySelector<HTMLInputElement>('[data-file-input]')!;
    drop.addEventListener('click', () => input.click());
    drop.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) void this.selectFiles([file]);
    });
    for (const type of ['dragenter', 'dragover'])
      drop.addEventListener(type, (event) => {
        event.preventDefault();
        drop.dataset.dragging = 'true';
      });
    for (const type of ['dragleave', 'drop'])
      drop.addEventListener(type, (event) => {
        event.preventDefault();
        drop.dataset.dragging = 'false';
      });
    drop.addEventListener(
      'drop',
      (event) => void this.selectFiles(Array.from(event.dataTransfer?.files ?? [])),
    );
    this.root
      .querySelector<HTMLSelectElement>('[data-backend]')
      ?.addEventListener('change', (event) =>
        localStorage.setItem('mediapolish-backend', (event.target as HTMLSelectElement).value),
      );
    this.root
      .querySelector('[data-clear-cache]')
      ?.addEventListener('click', () => void this.clearCache());
    this.root.querySelector('[data-release]')?.addEventListener('click', () => {
      this.worker.release();
      this.worker.cancel();
      setBackendStatus('AI model not loaded');
      this.status('AI model released. Your selected file remains local.');
    });
  }

  private switchTool(tool: Tool): void {
    if (tool === this.tool) return;
    if (
      ['modelChecking', 'modelDownloading', 'modelPreparing', 'processing'].includes(
        this.state.phase,
      ) &&
      !confirm('Cancel the current operation and switch tools?')
    )
      return;
    this.cancel(false);
    this.reset(false);
    this.tool = tool;
    this.state = new StateMachine();
    this.render();
    this.bind();
    void this.checkHardware();
  }

  private async selectFiles(files: File[]): Promise<void> {
    if (files.length !== 1) {
      this.error(
        'MediaPolish AI currently processes one file at a time. Select a single file to continue.',
      );
      return;
    }
    this.reset(false);
    this.state.transition('validating');
    const file = files[0]!;
    const inferred: Tool = file.type.startsWith('image/')
      ? 'background'
      : file.type.startsWith('audio/')
        ? 'audio'
        : this.tool;
    if (inferred !== this.tool) {
      this.tool = inferred;
      this.root
        .querySelectorAll('[role="tab"]')
        .forEach((tab) =>
          tab.setAttribute('aria-selected', String((tab as HTMLElement).dataset.tool === inferred)),
        );
    }
    try {
      if (this.tool === 'background') {
        await validateImageSignature(file);
        const url = this.urls.create(file);
        const dimensions = await getImageDimensions(url);
        this.selected = { file, tool: this.tool, url, ...dimensions };
      } else {
        validateAudioFile(file);
        this.selected = { file, tool: this.tool };
      }
      this.state.transition('fileReady');
      this.showSelection();
      this.announce(
        `${this.tool === 'background' ? 'Image' : 'Audio'} ready. Processing has not started.`,
      );
    } catch (error) {
      this.urls.clear();
      this.state.transition('error');
      this.error(error instanceof Error ? error.message : 'The file could not be validated.');
    }
  }

  private showSelection(): void {
    if (!this.selected) return;
    const selection = this.root.querySelector<HTMLElement>('[data-selection]')!;
    const { file } = this.selected;
    selection.innerHTML = `<article class="file-card" style="margin-top:1rem">${this.selected.url ? `<img class="file-preview" src="${this.selected.url}" alt="Local preview of selected image">` : ''}<dl class="metadata"><dt>Name</dt><dd data-filename></dd><dt>Type</dt><dd>${file.type || 'Browser-detected format'}</dd><dt>Size</dt><dd>${formatBytes(file.size)}</dd>${this.selected.width ? `<dt>Dimensions</dt><dd>${this.selected.width} × ${this.selected.height} pixels</dd>` : ''}</dl>
      ${this.tool === 'audio' ? `<label class="field"><span>Language</span><select data-language>${languages.map((language) => `<option value="${language === 'Auto Detect' ? '' : language.toLowerCase()}">${language}</option>`).join('')}</select></label><label class="field"><span><input type="checkbox" data-timestamps checked> Include timestamps for SRT and VTT exports</span></label>` : ''}
      <div class="button-row"><button class="button primary" type="button" data-process>${this.tool === 'background' ? 'Remove Background' : 'Transcribe Audio'}</button><button class="button" type="button" data-reset>Choose another file</button></div></article>`;
    selection.querySelector<HTMLElement>('[data-filename]')!.textContent = file.name;
    selection.querySelector('[data-process]')?.addEventListener('click', () => void this.process());
    selection.querySelector('[data-reset]')?.addEventListener('click', () => this.reset());
  }

  private async process(): Promise<void> {
    if (!this.selected || this.state.phase !== 'fileReady') return;
    this.state.transition('modelChecking');
    this.operationId = crypto.randomUUID();
    this.progress.clear();
    this.startedAt = performance.now();
    this.showModelCard('Initiating model');
    const preference = this.root.querySelector<HTMLSelectElement>('[data-backend]')!
      .value as BackendPreference;
    const webGpuAvailable = await detectWebGpu();
    const effectivePreference: BackendPreference =
      preference !== 'wasm' && !webGpuAvailable ? 'wasm' : preference;
    try {
      if (this.tool === 'background') {
        const buffer = await this.selected.file.arrayBuffer();
        this.worker.post(
          {
            type: 'run-image',
            id: this.operationId,
            file: buffer,
            mime: this.selected.file.type,
            preference: effectivePreference,
          },
          [buffer],
        );
      } else {
        const decoded = await decodeAudio(this.selected.file);
        this.selected.duration = decoded.duration;
        this.selected.samples = decoded.samples;
        if (decoded.duration > limits.audio.warningSeconds)
          this.announce('Long audio may process slowly and use significant memory.');
        const buffer = decoded.samples.buffer as ArrayBuffer;
        const language = this.root.querySelector<HTMLSelectElement>('[data-language]')?.value;
        const timestamps =
          this.root.querySelector<HTMLInputElement>('[data-timestamps]')?.checked ?? true;
        this.worker.post(
          {
            type: 'run-audio',
            id: this.operationId,
            samples: buffer,
            language,
            timestamps,
            preference: effectivePreference,
          },
          [buffer],
        );
        this.selected.samples = undefined;
      }
    } catch (error) {
      this.fail(error);
    }
  }

  private onWorkerMessage(message: WorkerResponse): void {
    if ('id' in message && message.id !== this.operationId) return;
    if (message.type === 'progress') {
      if (this.state.phase === 'modelChecking') this.state.transition('modelDownloading');
      this.progress.set(message.file ?? message.status ?? 'model', {
        loaded: message.loaded,
        total: message.total,
      });
      this.showModelCard(message.status ?? 'Downloading model file');
      return;
    }
    if (message.type === 'phase') {
      if (['modelChecking', 'modelDownloading'].includes(this.state.phase))
        this.state.phase = 'modelPreparing';
      this.showModelCard(message.phase);
      return;
    }
    if (message.type === 'backend') {
      setBackendStatus(
        message.fallback
          ? 'WebGPU failed — using WASM'
          : `${message.backend === 'webgpu' ? 'WebGPU' : 'WASM'} active`,
        true,
      );
      this.root.querySelector<HTMLElement>('[data-local-status]')!.textContent =
        `${message.backend === 'webgpu' ? 'WebGPU' : 'WebAssembly'} model ready`;
      if (message.fallback)
        this.announce(
          'WebGPU acceleration could not be started. MediaPolish AI switched to WebAssembly processing. Your file remains on this device.',
        );
      this.state.phase = 'processing';
      this.showModelCard(this.tool === 'background' ? 'Removing background' : 'Transcribing audio');
      this.startTimer();
      return;
    }
    if (message.type === 'image-result') {
      this.completeImage(new Blob([message.buffer], { type: message.mime }));
      return;
    }
    if (message.type === 'audio-result') {
      this.completeTranscript(message.text, message.chunks, message.language);
      return;
    }
    if (message.type === 'error') this.fail(new Error(this.friendlyWorkerError(message.message)));
  }

  private showModelCard(phase: string): void {
    const detail = this.root.querySelector<HTMLElement>('[data-status-detail]')!;
    const aggregate = aggregateProgress(this.progress.values());
    const percent = aggregate.percent;
    detail.innerHTML = `<div class="model-card"><span class="eyebrow">${this.tool === 'background' ? 'Background remover' : 'Audio transcriber'}</span><h3>${models[this.tool].label}</h3><p data-phase>${phase}</p><div class="progress-track ${percent === undefined ? 'indeterminate' : ''}" ${percent === undefined ? 'role="progressbar" aria-label="Model loading"' : `role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percent)}"`}><div class="progress-bar" style="--progress:${percent ?? 0}%"></div></div>${percent === undefined ? '<p class="muted">Progress total is not available for this phase.</p>' : `<p class="muted">${Math.round(percent)}% · ${formatBytes(aggregate.loaded)} of ${formatBytes(aggregate.total!)}</p>`}<p class="muted">The AI model is downloaded and cached in your browser. Later runs will usually reuse it while your browser retains the cache.</p><button class="button danger" type="button" data-cancel>Cancel</button></div>${renderAdSlot('model')}`;
    detail.querySelector('[data-cancel]')?.addEventListener('click', () => this.cancel());
  }

  private completeImage(blob: Blob): void {
    this.stopTimer();
    this.state.phase = 'success';
    this.resultBlob = blob;
    this.root.querySelector('.workspace-body')?.classList.add('result-mode');
    const detail = this.root.querySelector<HTMLElement>('[data-status-detail]')!;
    detail.innerHTML = `<div class="result-panel"><span class="eyebrow">Complete</span><h3>Background removed locally</h3><p class="muted" data-editor-status>Preparing the local refinement editor…</p><div class="image-editor-viewport"><canvas class="result-image image-editor-canvas" data-result-canvas aria-label="Editable processed image preview"></canvas></div><fieldset class="editor-controls"><legend>Refine the cutout</legend><p class="muted">Drag over the image to erase background mistakes or restore original pixels. Editing remains on this device.</p><div class="editor-control-grid"><label class="field compact-field"><span>Brush action</span><select data-brush-mode data-editor-control disabled><option value="erase">Erase pixels</option><option value="restore">Restore pixels</option></select></label><label class="field compact-field"><span>Brush size: <output data-brush-size-output>48</output> px</span><input type="range" min="4" max="240" value="48" data-brush-size data-editor-control disabled></label><label class="field compact-field"><span>Edge softness: <output data-brush-softness-output>35</output>%</span><input type="range" min="0" max="100" value="35" data-brush-softness data-editor-control disabled></label><label class="field compact-field"><span>Zoom</span><select data-editor-zoom data-editor-control disabled><option value="50">50%</option><option value="100" selected>100%</option><option value="150">150%</option><option value="200">200%</option></select></label></div><div class="button-row"><button class="button" type="button" data-undo data-editor-control disabled>Undo brush stroke</button><button class="button" type="button" data-redo data-editor-control disabled>Redo brush stroke</button></div></fieldset><div class="button-row" role="group" aria-label="Before and after preview"><button class="button" type="button" data-show-original data-editor-control disabled>Show original</button><button class="button" type="button" data-show-result data-editor-control disabled>Show edited result</button></div><fieldset class="color-controls"><legend>Output background</legend><button class="swatch" type="button" data-bg="transparent" data-editor-control disabled aria-label="Transparent background" style="background:repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 50% / 10px 10px"></button><button class="swatch" type="button" data-bg="#ffffff" data-editor-control disabled aria-label="White background" style="background:#fff"></button><button class="swatch" type="button" data-bg="#000000" data-editor-control disabled aria-label="Black background" style="background:#000"></button><input class="swatch" type="color" data-custom-bg data-editor-control disabled value="#71e6c2" aria-label="Custom solid background color"></fieldset><div class="button-row"><button class="button primary" data-download-png data-editor-control disabled>Download PNG</button><button class="button" data-download-webp data-editor-control disabled>Download WebP</button><button class="button" data-download-jpg disabled title="Select a solid background first">Download JPEG</button><button class="button" data-reset>Start over</button></div></div>${renderAdSlot('result')}`;
    detail
      .querySelector<HTMLInputElement>('[data-brush-size]')!
      .setAttribute('aria-label', 'Brush size in pixels');
    detail
      .querySelector<HTMLInputElement>('[data-brush-softness]')!
      .setAttribute('aria-label', 'Edge softness percentage');
    let background = 'transparent';
    detail
      .querySelector('[data-show-original]')
      ?.addEventListener('click', () => this.brushEditor?.showOriginal());
    detail
      .querySelector('[data-show-result]')
      ?.addEventListener('click', () => this.brushEditor?.showResult());
    detail
      .querySelector<HTMLSelectElement>('[data-brush-mode]')
      ?.addEventListener('change', (event) =>
        this.brushEditor?.setMode((event.target as HTMLSelectElement).value as BrushMode),
      );
    detail
      .querySelector<HTMLInputElement>('[data-brush-size]')
      ?.addEventListener('input', (event) => {
        const value = Number((event.target as HTMLInputElement).value);
        this.brushEditor?.setSize(value);
        detail.querySelector<HTMLOutputElement>('[data-brush-size-output]')!.value = String(value);
      });
    detail
      .querySelector<HTMLInputElement>('[data-brush-softness]')
      ?.addEventListener('input', (event) => {
        const value = Number((event.target as HTMLInputElement).value);
        this.brushEditor?.setSoftness(value / 100);
        detail.querySelector<HTMLOutputElement>('[data-brush-softness-output]')!.value =
          String(value);
      });
    detail
      .querySelector<HTMLSelectElement>('[data-editor-zoom]')
      ?.addEventListener('change', (event) =>
        this.brushEditor?.setZoom(Number((event.target as HTMLSelectElement).value)),
      );
    detail.querySelector('[data-undo]')?.addEventListener('click', () => this.brushEditor?.undo());
    detail.querySelector('[data-redo]')?.addEventListener('click', () => this.brushEditor?.redo());
    detail.querySelectorAll<HTMLButtonElement>('[data-bg]').forEach((button) =>
      button.addEventListener('click', () => {
        background = button.dataset.bg!;
        this.brushEditor?.setBackground(background);
        detail.querySelector<HTMLButtonElement>('[data-download-jpg]')!.disabled =
          background === 'transparent';
      }),
    );
    detail
      .querySelector<HTMLInputElement>('[data-custom-bg]')
      ?.addEventListener('input', (event) => {
        background = (event.target as HTMLInputElement).value;
        this.brushEditor?.setBackground(background);
        detail.querySelector<HTMLButtonElement>('[data-download-jpg]')!.disabled = false;
      });
    detail
      .querySelector('[data-download-png]')
      ?.addEventListener('click', () => void this.exportEditedImage('image/png', 'png'));
    detail
      .querySelector('[data-download-webp]')
      ?.addEventListener('click', () => void this.exportEditedImage('image/webp', 'webp'));
    detail
      .querySelector('[data-download-jpg]')
      ?.addEventListener('click', () => void this.exportEditedImage('image/jpeg', 'jpg'));
    detail.querySelector('[data-reset]')?.addEventListener('click', () => this.reset());
    const canvas = detail.querySelector<HTMLCanvasElement>('[data-result-canvas]')!;
    canvas.setAttribute('role', 'img');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-describedby', 'brush-help');
    const brushHelp = detail.querySelector<HTMLElement>('.editor-controls > .muted')!;
    brushHelp.id = 'brush-help';
    brushHelp.textContent =
      'Drag over the image to paint. For keyboard editing, focus the image, move the brush with the arrow keys, and press Space or Enter to apply it. Editing remains on this device.';
    const resultAtStart = this.resultBlob;
    void BrushEditor.create(canvas, blob, this.selected!.file, (undoCount, redoCount) => {
      detail.querySelector<HTMLButtonElement>('[data-undo]')!.disabled = undoCount === 0;
      detail.querySelector<HTMLButtonElement>('[data-redo]')!.disabled = redoCount === 0;
    })
      .then((editor) => {
        if (this.resultBlob !== resultAtStart) {
          editor.release();
          return;
        }
        this.brushEditor = editor;
        detail
          .querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>(
            '[data-editor-control]',
          )
          .forEach((control) => {
            if (!control.hasAttribute('data-undo') && !control.hasAttribute('data-redo')) {
              control.disabled = false;
            }
          });
        detail.querySelector<HTMLElement>('[data-editor-status]')!.textContent =
          'Refinement editor ready. Erase or restore pixels, then export the edited result.';
      })
      .catch(() => {
        detail.querySelector<HTMLElement>('[data-editor-status]')!.textContent =
          'The refinement editor could not start on this browser. Start over or try another current browser.';
      });
    this.announce('Background removal complete. Download controls are ready.');
  }

  private async exportEditedImage(type: string, extension: string): Promise<void> {
    if (!this.selected || !this.brushEditor) return;
    const blob = await this.brushEditor.export(type);
    if (!blob) {
      this.error('The browser could not create this export. Your result remains local.');
      return;
    }
    downloadBlob(blob, outputFilename(this.selected.file.name, 'background-removed', extension));
  }

  private completeTranscript(text: string, chunks: TranscriptChunk[], language?: string): void {
    this.stopTimer();
    this.state.phase = 'success';
    this.root.querySelector('.workspace-body')?.classList.add('result-mode');
    if (this.selected && !this.selected.url)
      this.selected.url = this.urls.create(this.selected.file);
    const detail = this.root.querySelector<HTMLElement>('[data-status-detail]')!;
    const elapsed = (performance.now() - this.startedAt) / 1000;
    detail.innerHTML = `<div class="result-panel"><span class="eyebrow">Complete · ${formatDuration(elapsed)}</span><h3>Transcript ready</h3>${language ? `<p class="muted">Language: ${language}</p>` : ''}<div data-synchronized-transcript></div><p class="muted" data-count></p><div class="button-row"><button class="button primary" data-copy>Copy transcript</button><button class="button" data-txt>Download TXT</button><button class="button" data-srt>Download SRT</button><button class="button" data-vtt>Download VTT</button><button class="button" data-reset>Start over</button></div><p class="muted">Whisper Tiny is optimized for speed and local processing. Review important transcripts, especially for high-stakes use.</p></div>${renderAdSlot('result')}`;
    const updateCount = (updatedText: string) => {
      detail.querySelector<HTMLElement>('[data-count]')!.textContent =
        `${updatedText.trim() ? updatedText.trim().split(/\s+/).length : 0} words · ${updatedText.length} characters`;
    };
    this.transcriptEditor = new SynchronizedTranscriptEditor(
      detail.querySelector<HTMLElement>('[data-synchronized-transcript]')!,
      this.selected!.url!,
      text,
      chunks,
      updateCount,
    );
    const timestampsAvailable = this.transcriptEditor.getChunks().length > 0;
    const srtButton = detail.querySelector<HTMLButtonElement>('[data-srt]')!;
    const vttButton = detail.querySelector<HTMLButtonElement>('[data-vtt]')!;
    srtButton.disabled = !timestampsAvailable;
    vttButton.disabled = !timestampsAvailable;
    if (!timestampsAvailable) {
      srtButton.title = 'Timestamps are unavailable';
      vttButton.title = 'Timestamps are unavailable';
    }
    detail
      .querySelector('[data-copy]')
      ?.addEventListener(
        'click',
        () => void navigator.clipboard.writeText(this.transcriptEditor?.getText() ?? ''),
      );
    detail
      .querySelector('[data-txt]')
      ?.addEventListener('click', () =>
        this.exportText(this.transcriptEditor?.getText() ?? '', 'txt', 'text/plain'),
      );
    detail
      .querySelector('[data-srt]')
      ?.addEventListener('click', () =>
        this.exportText(
          toSrt(this.transcriptEditor?.getChunks() ?? []),
          'srt',
          'application/x-subrip',
        ),
      );
    detail
      .querySelector('[data-vtt]')
      ?.addEventListener('click', () =>
        this.exportText(toVtt(this.transcriptEditor?.getChunks() ?? []), 'vtt', 'text/vtt'),
      );
    detail.querySelector('[data-reset]')?.addEventListener('click', () => this.reset());
    this.announce('Transcription complete. The editable transcript and export controls are ready.');
  }

  private exportText(text: string, extension: string, type: string): void {
    if (!this.selected) return;
    downloadBlob(
      new Blob([text], { type: `${type};charset=utf-8` }),
      outputFilename(this.selected.file.name, 'transcript', extension),
    );
  }
  private cancel(announce = true): void {
    this.worker.cancel();
    this.stopTimer();
    if (
      ['modelChecking', 'modelDownloading', 'modelPreparing', 'processing'].includes(
        this.state.phase,
      )
    )
      this.state.phase = 'cancelled';
    this.status('Processing was cancelled. Your file was not uploaded.');
    setBackendStatus('AI model not loaded');
    if (announce) this.announce('Processing was cancelled. Your file was not uploaded.');
    if (this.selected) this.showSelection();
  }
  private reset(focus = true): void {
    this.worker.cancel();
    this.stopTimer();
    this.brushEditor?.release();
    this.brushEditor = null;
    this.transcriptEditor?.release();
    this.transcriptEditor = null;
    this.urls.clear();
    this.selected = null;
    this.resultBlob = null;
    this.operationId = '';
    this.progress.clear();
    this.state = new StateMachine();
    this.root.querySelector('.workspace-body')?.classList.remove('result-mode');
    const selection = this.root.querySelector<HTMLElement>('[data-selection]');
    if (selection) selection.replaceChildren();
    const detail = this.root.querySelector<HTMLElement>('[data-status-detail]');
    if (detail)
      detail.innerHTML =
        '<p class="muted">The model starts downloading only after you choose a valid file and press the action button.</p>';
    setBackendStatus('AI model not loaded');
    if (focus) this.root.querySelector<HTMLElement>('[data-drop-zone]')?.focus();
  }
  private fail(error: unknown): void {
    this.worker.cancel();
    this.stopTimer();
    this.state.phase = 'error';
    this.error(
      error instanceof Error
        ? error.message
        : 'Processing could not be completed. Your file stayed on this device.',
    );
    setBackendStatus('Processing unavailable');
  }
  private error(message: string): void {
    const selection = this.root.querySelector<HTMLElement>('[data-selection]');
    if (selection)
      selection.innerHTML = `<div class="error-panel" role="alert" style="margin-top:1rem"><strong>We could not continue</strong><p></p></div>`;
    selection?.querySelector('p')?.append(document.createTextNode(message));
    this.announce(message);
  }
  private status(message: string): void {
    const detail = this.root.querySelector<HTMLElement>('[data-status-detail]');
    if (detail) {
      detail.replaceChildren();
      const paragraph = document.createElement('p');
      paragraph.className = 'muted';
      paragraph.textContent = message;
      detail.append(paragraph);
    }
  }
  private announce(message: string): void {
    const live = this.root.querySelector<HTMLElement>('[data-live]');
    if (live) live.textContent = message;
  }
  private friendlyWorkerError(message: string): string {
    if (!navigator.onLine)
      return 'This AI model is not available locally yet. Connect to the internet once to download it, then try again. Your file stayed local.';
    return `Local AI processing could not start: ${message.slice(0, 180)}. Try Force WASM or a smaller file. Your file was not uploaded.`;
  }
  private startTimer(): void {
    this.stopTimer();
    this.timer = window.setInterval(() => {
      const phase = this.root.querySelector<HTMLElement>('[data-phase]');
      if (phase)
        phase.textContent = `${this.tool === 'background' ? 'Removing background' : 'Transcribing audio'} · ${formatDuration((performance.now() - this.startedAt) / 1000)} elapsed`;
    }, 1000);
  }
  private stopTimer(): void {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
  }
  private async checkHardware(): Promise<void> {
    const available = await detectWebGpu();
    const hardware = this.root.querySelector<HTMLElement>('[data-hardware]');
    if (hardware)
      hardware.textContent = available
        ? 'WebGPU is available. It becomes active only after model initialization succeeds.'
        : 'WebGPU is unavailable; WebAssembly remains available and may be slower.';
    setBackendStatus(available ? 'WebGPU available' : 'AI model not loaded');
  }
  private async updateStorage(): Promise<void> {
    const storage = this.root.querySelector<HTMLElement>('[data-storage]');
    if (!storage) return;
    const estimate = await estimateStorage();
    storage.textContent =
      estimate.usage !== undefined && estimate.quota !== undefined
        ? `This origin uses approximately ${formatBytes(estimate.usage)} of ${formatBytes(estimate.quota)} available.`
        : 'This browser does not expose a storage estimate.';
  }
  private async clearCache(): Promise<void> {
    if (!confirm('Clear MediaPolish AI model files? They will need to download again.')) return;
    try {
      const removed = await clearKnownModelCaches();
      this.status(`Removed ${removed} known cached model response${removed === 1 ? '' : 's'}.`);
      await this.updateStorage();
    } catch {
      this.error(
        'The model cache could not be cleared. Try clearing site data in browser settings.',
      );
    }
  }
}
