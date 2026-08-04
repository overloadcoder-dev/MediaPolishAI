export type Tool = 'background' | 'audio';
export type BackendPreference = 'auto' | 'webgpu' | 'wasm';

export const models = {
  background: {
    id: 'onnx-community/ormbg-ONNX',
    label: 'ORMBG background removal',
    task: 'background-removal',
    license: 'Apache-2.0',
    dtype: { webgpu: 'fp16', wasm: 'q8' },
  },
  audio: {
    id: 'onnx-community/whisper-tiny',
    label: 'Whisper Tiny multilingual',
    task: 'automatic-speech-recognition',
    license: 'Apache-2.0 (base model)',
    dtype: { webgpu: 'fp16', wasm: 'q4' },
  },
} as const;

export const MODEL_CACHE_PREFIXES = [
  'https://huggingface.co/onnx-community/ormbg-ONNX',
  'https://huggingface.co/onnx-community/whisper-tiny',
];
