import type { BackendPreference } from '../config/models.config';

export type BackendDecision = { attempts: ('webgpu' | 'wasm')[]; available: boolean };

export function decideBackends(
  preference: BackendPreference,
  webgpuAvailable: boolean,
): BackendDecision {
  if (preference === 'wasm') return { attempts: ['wasm'], available: false };
  if (preference === 'webgpu')
    return {
      attempts: webgpuAvailable ? ['webgpu', 'wasm'] : ['wasm'],
      available: webgpuAvailable,
    };
  return { attempts: webgpuAvailable ? ['webgpu', 'wasm'] : ['wasm'], available: webgpuAvailable };
}

export async function detectWebGpu(): Promise<boolean> {
  if (!window.isSecureContext || !('gpu' in navigator)) return false;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return Boolean(await gpu?.requestAdapter());
  } catch {
    return false;
  }
}
