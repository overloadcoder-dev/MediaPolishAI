/// <reference lib="webworker" />
import { models, type BackendPreference, type Tool } from '../config/models.config';
import type { WorkerRequest, WorkerResponse } from './worker-messages';

declare const self: DedicatedWorkerGlobalScope;
type DisposablePipeline = ((
  input: unknown,
  options?: Record<string, unknown>,
) => Promise<unknown>) & { dispose?: () => Promise<void> };
let active: { tool: Tool; backend: 'webgpu' | 'wasm'; pipeline: DisposablePipeline } | null = null;

function send(message: WorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

async function release(): Promise<void> {
  await active?.pipeline.dispose?.();
  active = null;
}

async function getPipeline(
  tool: Tool,
  preference: BackendPreference,
  id: string,
): Promise<{ pipeline: DisposablePipeline; backend: 'webgpu' | 'wasm' }> {
  if (active?.tool === tool) return active;
  await release();
  const webgpu = preference !== 'wasm';
  const attempts: ('webgpu' | 'wasm')[] = webgpu ? ['webgpu', 'wasm'] : ['wasm'];
  let lastError: unknown;
  const { pipeline } = await import('@huggingface/transformers');
  for (const [index, backend] of attempts.entries()) {
    try {
      send({
        type: 'phase',
        id,
        phase: backend === 'webgpu' ? 'Preparing WebGPU' : 'Preparing WebAssembly',
      });
      const config = models[tool];
      const created = await pipeline(config.task, config.id, {
        device: backend,
        dtype: config.dtype[backend],
        progress_callback: (event: Record<string, unknown>) =>
          send({
            type: 'progress',
            id,
            status: String(event.status ?? 'Loading model'),
            file: typeof event.file === 'string' ? event.file : undefined,
            loaded: typeof event.loaded === 'number' ? event.loaded : undefined,
            total: typeof event.total === 'number' ? event.total : undefined,
            progress: typeof event.progress === 'number' ? event.progress : undefined,
          }),
      });
      active = { tool, backend, pipeline: created as unknown as DisposablePipeline };
      send({ type: 'backend', id, backend, fallback: index > 0 });
      return active;
    } catch (error) {
      lastError = error;
      await release();
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('No local AI backend could be initialized.');
}

async function runImage(message: Extract<WorkerRequest, { type: 'run-image' }>): Promise<void> {
  if (import.meta.env.VITE_AI_MOCK_MODE === 'true') {
    send({
      type: 'progress',
      id: message.id,
      status: 'Downloading model file',
      loaded: 50,
      total: 100,
      progress: 50,
    });
    send({
      type: 'backend',
      id: message.id,
      backend: message.preference === 'wasm' ? 'wasm' : 'webgpu',
      fallback: false,
    });
    send({ type: 'image-result', id: message.id, buffer: message.file, mime: message.mime }, [
      message.file,
    ]);
    return;
  }
  const { pipeline } = await getPipeline('background', message.preference, message.id);
  send({ type: 'phase', id: message.id, phase: 'Removing background' });
  const { RawImage } = await import('@huggingface/transformers');
  const input = await RawImage.fromBlob(new Blob([message.file], { type: message.mime }));
  const output = (await pipeline(input)) as { toBlob(type?: string): Promise<Blob> };
  const blob = await output.toBlob('image/png');
  const buffer = await blob.arrayBuffer();
  send({ type: 'image-result', id: message.id, buffer, mime: 'image/png' }, [buffer]);
}

async function runAudio(message: Extract<WorkerRequest, { type: 'run-audio' }>): Promise<void> {
  if (import.meta.env.VITE_AI_MOCK_MODE === 'true') {
    send({
      type: 'progress',
      id: message.id,
      status: 'Loading model',
      loaded: 100,
      total: 100,
      progress: 100,
    });
    send({
      type: 'backend',
      id: message.id,
      backend: message.preference === 'wasm' ? 'wasm' : 'webgpu',
      fallback: false,
    });
    send({
      type: 'audio-result',
      id: message.id,
      text: 'Your private test transcript is ready.',
      chunks: message.timestamps
        ? [{ text: 'Your private test transcript is ready.', timestamp: [0, 2.4] }]
        : [],
      language: message.language || 'auto',
    });
    return;
  }
  const { pipeline } = await getPipeline('audio', message.preference, message.id);
  send({ type: 'phase', id: message.id, phase: 'Transcribing audio' });
  const result = (await pipeline(new Float32Array(message.samples), {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: message.timestamps,
    language: message.language || undefined,
    task: 'transcribe',
  })) as {
    text: string;
    chunks?: { text: string; timestamp: [number, number | null] }[];
    language?: string;
  };
  send({
    type: 'audio-result',
    id: message.id,
    text: result.text,
    chunks: result.chunks ?? [],
    language: result.language,
  });
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.type === 'release') {
    void release();
    return;
  }
  const operation = request.type === 'run-image' ? runImage(request) : runAudio(request);
  operation.catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'The AI worker stopped unexpectedly.';
    send({
      type: 'error',
      id: request.id,
      message,
      tool: request.type === 'run-image' ? 'background' : 'audio',
    });
  });
};
