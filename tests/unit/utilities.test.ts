import { describe, expect, it } from 'vitest';
import { canTransition, StateMachine } from '../../src/app/state-machine';
import { decideBackends } from '../../src/services/capability-detector';
import { formatBytes, formatDuration } from '../../src/utils/format';
import { normalizeExtension, outputFilename, safeStem } from '../../src/utils/safe-filename';
import { toSrt, toVtt } from '../../src/utils/subtitle-formatters';
import { aggregateProgress } from '../../src/components/model-progress';

describe('format and filenames', () => {
  it('normalizes extensions and safely creates names', () => {
    expect(normalizeExtension('Photo.JPEG')).toBe('jpeg');
    expect(safeStem('../My <Photo>.PNG')).toBe('My-Photo');
    expect(outputFilename('photo.png', 'background-removed', 'PNG')).toBe(
      'photo-background-removed.png',
    );
  });
  it('formats bytes and durations', () => {
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3661)).toBe('1:01:01');
  });
});

describe('state and backend decisions', () => {
  it('allows only explicit transitions', () => {
    const state = new StateMachine();
    state.transition('validating');
    state.transition('fileReady');
    expect(state.phase).toBe('fileReady');
    expect(canTransition('idle', 'success')).toBe(false);
    expect(() => state.transition('success')).toThrow('Invalid transition');
  });
  it('falls back once or forces wasm', () => {
    expect(decideBackends('auto', true).attempts).toEqual(['webgpu', 'wasm']);
    expect(decideBackends('webgpu', false).attempts).toEqual(['wasm']);
    expect(decideBackends('wasm', true).attempts).toEqual(['wasm']);
  });
});

describe('progress and subtitles', () => {
  it('aggregates only trustworthy totals', () => {
    expect(
      aggregateProgress([
        { loaded: 25, total: 50 },
        { loaded: 10, total: 50 },
      ]),
    ).toMatchObject({ loaded: 35, total: 100, percent: 35 });
    expect(aggregateProgress([{ loaded: 5 }]).percent).toBeUndefined();
  });
  it('orders and formats subtitle timestamps', () => {
    const chunks = [
      { text: ' Hello ', timestamp: [0, 1.25] as [number, number] },
      { text: 'World', timestamp: [1.25, 2] as [number, number] },
    ];
    expect(toSrt(chunks)).toContain('00:00:00,000 --> 00:00:01,250');
    expect(toVtt(chunks)).toContain('WEBVTT\n\n00:00:00.000 --> 00:00:01.250');
    expect(toSrt([{ text: 'bad', timestamp: [2, 1] }])).toBe('');
  });
});
