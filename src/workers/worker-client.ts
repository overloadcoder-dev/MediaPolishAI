import type { WorkerRequest, WorkerResponse } from './worker-messages';

export class WorkerClient {
  private worker: Worker | null = null;
  private listeners = new Set<(message: WorkerResponse) => void>();
  private get current(): Worker {
    this.worker ??= new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) =>
      this.listeners.forEach((listener) => listener(event.data));
    this.worker.onerror = () => this.cancel();
    return this.worker;
  }
  subscribe(listener: (message: WorkerResponse) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: WorkerRequest, transfer: Transferable[] = []): void {
    this.current.postMessage(message, transfer);
  }
  release(): void {
    this.worker?.postMessage({ type: 'release' } satisfies WorkerRequest);
  }
  cancel(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
