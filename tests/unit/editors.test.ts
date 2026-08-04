import { describe, expect, it } from 'vitest';
import {
  activeSegmentIndex,
  createSegments,
  mergeWithPrevious,
  segmentText,
  splitSegment,
  toTranscriptChunks,
} from '../../src/tools/audio-transcriber/transcript-editor';
import { interpolatePoints } from '../../src/tools/background-remover/brush-editor';

describe('timestamp transcript editing', () => {
  const segments = createSegments([
    { text: 'First sentence', timestamp: [0, 2] },
    { text: 'Second sentence', timestamp: [2, 4] },
  ]);

  it('keeps timestamp order and finds the active segment', () => {
    expect(segments.map((segment) => segment.start)).toEqual([0, 2]);
    expect(activeSegmentIndex(segments, 2.5)).toBe(1);
    expect(segmentText(segments)).toBe('First sentence Second sentence');
  });

  it('splits at the text cursor and divides the timestamp', () => {
    const split = splitSegment(segments, 0, 5);
    expect(split).toHaveLength(3);
    expect(split[0]).toMatchObject({ text: 'First', start: 0, end: 1 });
    expect(split[1]).toMatchObject({ text: 'sentence', start: 1, end: 2 });
  });

  it('merges adjacent text and preserves the full range', () => {
    const merged = mergeWithPrevious(segments, 1);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ text: 'First sentence Second sentence', start: 0, end: 4 });
    expect(toTranscriptChunks(merged)[0]?.timestamp).toEqual([0, 4]);
  });
});

describe('brush stroke interpolation', () => {
  it('fills long pointer movements without gaps', () => {
    const points = interpolatePoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 3);
    expect(points.length).toBeGreaterThan(1);
    expect(points.at(-1)).toEqual({ x: 10, y: 0 });
  });
});
