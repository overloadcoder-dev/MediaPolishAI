import type { BackendPreference, Tool } from '../config/models.config';
import type { TranscriptChunk } from '../utils/subtitle-formatters';

export type WorkerRequest =
  | {
      type: 'run-image';
      id: string;
      file: ArrayBuffer;
      mime: string;
      preference: BackendPreference;
    }
  | {
      type: 'run-audio';
      id: string;
      samples: ArrayBuffer;
      language?: string;
      timestamps: boolean;
      preference: BackendPreference;
    }
  | { type: 'release' };

export type WorkerResponse =
  | { type: 'phase'; id: string; phase: string }
  | {
      type: 'progress';
      id: string;
      file?: string;
      loaded?: number;
      total?: number;
      progress?: number;
      status?: string;
    }
  | { type: 'backend'; id: string; backend: 'webgpu' | 'wasm'; fallback: boolean }
  | { type: 'image-result'; id: string; buffer: ArrayBuffer; mime: string }
  | { type: 'audio-result'; id: string; text: string; chunks: TranscriptChunk[]; language?: string }
  | { type: 'error'; id: string; message: string; tool: Tool };
