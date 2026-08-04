export type Phase =
  | 'idle'
  | 'validating'
  | 'fileReady'
  | 'modelChecking'
  | 'modelDownloading'
  | 'modelPreparing'
  | 'modelReady'
  | 'processing'
  | 'success'
  | 'cancelled'
  | 'error';

const transitions: Record<Phase, readonly Phase[]> = {
  idle: ['validating'],
  validating: ['fileReady', 'error', 'idle'],
  fileReady: ['modelChecking', 'idle', 'validating'],
  modelChecking: ['modelDownloading', 'modelPreparing', 'error', 'cancelled'],
  modelDownloading: ['modelPreparing', 'error', 'cancelled'],
  modelPreparing: ['modelReady', 'error', 'cancelled'],
  modelReady: ['processing', 'idle', 'validating'],
  processing: ['success', 'error', 'cancelled'],
  success: ['idle', 'validating'],
  cancelled: ['fileReady', 'idle', 'validating'],
  error: ['fileReady', 'idle', 'validating'],
};

export function canTransition(from: Phase, to: Phase): boolean {
  return transitions[from].includes(to);
}

export class StateMachine {
  constructor(public phase: Phase = 'idle') {}
  transition(next: Phase): Phase {
    if (!canTransition(this.phase, next))
      throw new Error(`Invalid transition: ${this.phase} -> ${next}`);
    this.phase = next;
    return next;
  }
}
