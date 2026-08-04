import type { TranscriptChunk } from '../../utils/subtitle-formatters';
import { formatDuration } from '../../utils/format';

export interface TranscriptSegment {
  id: string;
  text: string;
  start: number;
  end: number;
}

export function createSegments(chunks: TranscriptChunk[]): TranscriptSegment[] {
  return chunks
    .filter(
      (chunk): chunk is TranscriptChunk & { timestamp: [number, number] } =>
        chunk.timestamp[1] !== null &&
        Number.isFinite(chunk.timestamp[0]) &&
        Number.isFinite(chunk.timestamp[1]) &&
        chunk.timestamp[1] >= chunk.timestamp[0],
    )
    .sort((left, right) => left.timestamp[0] - right.timestamp[0])
    .map((chunk, index) => ({
      id: `segment-${index + 1}`,
      text: chunk.text.trim(),
      start: chunk.timestamp[0],
      end: chunk.timestamp[1],
    }));
}

export function segmentText(segments: TranscriptSegment[]): string {
  return segments
    .map((segment) => segment.text.trim())
    .filter(Boolean)
    .join(' ');
}

export function toTranscriptChunks(segments: TranscriptSegment[]): TranscriptChunk[] {
  return segments.map((segment) => ({
    text: segment.text,
    timestamp: [segment.start, segment.end],
  }));
}

export function activeSegmentIndex(segments: TranscriptSegment[], currentTime: number): number {
  return segments.findIndex(
    (segment, index) =>
      currentTime >= segment.start &&
      (currentTime < segment.end || (index === segments.length - 1 && currentTime <= segment.end)),
  );
}

export function splitSegment(
  segments: TranscriptSegment[],
  index: number,
  cursor: number,
): TranscriptSegment[] {
  const segment = segments[index];
  if (!segment) return segments;
  const safeCursor = Math.max(0, Math.min(cursor, segment.text.length));
  const leftText = segment.text.slice(0, safeCursor).trim();
  const rightText = segment.text.slice(safeCursor).trim();
  if (!leftText || !rightText || segment.end <= segment.start) return segments;
  const midpoint = segment.start + (segment.end - segment.start) / 2;
  return [
    ...segments.slice(0, index),
    { ...segment, id: `${segment.id}-a`, text: leftText, end: midpoint },
    { ...segment, id: `${segment.id}-b`, text: rightText, start: midpoint },
    ...segments.slice(index + 1),
  ];
}

export function mergeWithPrevious(
  segments: TranscriptSegment[],
  index: number,
): TranscriptSegment[] {
  if (index <= 0 || index >= segments.length) return segments;
  const previous = segments[index - 1]!;
  const current = segments[index]!;
  const merged: TranscriptSegment = {
    id: `${previous.id}-merged`,
    text: `${previous.text.trim()} ${current.text.trim()}`.trim(),
    start: previous.start,
    end: current.end,
  };
  return [...segments.slice(0, index - 1), merged, ...segments.slice(index + 1)];
}

export class SynchronizedTranscriptEditor {
  private segments: TranscriptSegment[];
  private fallbackText: string;
  private audio: HTMLAudioElement;

  constructor(
    private root: HTMLElement,
    audioUrl: string,
    text: string,
    chunks: TranscriptChunk[],
    private onChange: (text: string) => void,
  ) {
    this.segments = createSegments(chunks);
    this.fallbackText = text;
    this.root.innerHTML = `<div class="audio-review"><audio controls preload="metadata" data-audio-player></audio><label class="field compact-field"><span>Playback speed</span><select data-playback-rate><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label></div><div data-transcript-content></div>`;
    this.audio = this.root.querySelector<HTMLAudioElement>('[data-audio-player]')!;
    this.audio.src = audioUrl;
    this.audio.addEventListener('timeupdate', () => this.updateActiveSegment());
    this.root
      .querySelector<HTMLSelectElement>('[data-playback-rate]')!
      .addEventListener('change', (event) => {
        this.audio.playbackRate = Number((event.target as HTMLSelectElement).value);
      });
    this.renderContent();
  }

  getText(): string {
    return this.segments.length ? segmentText(this.segments) : this.fallbackText;
  }
  getChunks(): TranscriptChunk[] {
    return toTranscriptChunks(this.segments);
  }

  release(): void {
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  private renderContent(focusIndex?: number): void {
    const content = this.root.querySelector<HTMLElement>('[data-transcript-content]')!;
    if (!this.segments.length) {
      content.innerHTML = `<label class="field"><span>Edit transcript</span><textarea data-transcript></textarea></label><p class="muted">Timestamp segments were not returned, so synchronized editing and subtitle exports are unavailable.</p>`;
      const textarea = content.querySelector<HTMLTextAreaElement>('[data-transcript]')!;
      textarea.value = this.fallbackText;
      textarea.addEventListener('input', () => {
        this.fallbackText = textarea.value;
        this.onChange(this.getText());
      });
      this.onChange(this.getText());
      return;
    }

    content.innerHTML = `<div class="segment-editor-heading"><div><h4>Timestamp segments</h4><p class="muted">Select a timestamp to seek. Edit text, split at the cursor, or merge it with the previous segment.</p></div><span class="muted">${this.segments.length} segments</span></div><div class="transcript-segments" data-segment-list></div>`;
    const list = content.querySelector<HTMLElement>('[data-segment-list]')!;
    this.segments.forEach((segment, index) => {
      const article = document.createElement('article');
      article.className = 'transcript-segment';
      article.dataset.segmentIndex = String(index);
      article.innerHTML = `<div class="segment-time"><button class="button" type="button" data-seek aria-label="Seek to segment ${index + 1}">${formatDuration(segment.start)} – ${formatDuration(segment.end)}</button></div><label><span class="sr-only">Transcript segment ${index + 1}</span><textarea class="segment-text" data-segment-text></textarea></label><div class="segment-actions"><button class="button" type="button" data-split>Split at cursor</button><button class="button" type="button" data-merge ${index === 0 ? 'disabled' : ''}>Merge previous</button></div>`;
      const textarea = article.querySelector<HTMLTextAreaElement>('[data-segment-text]')!;
      textarea.value = segment.text;
      textarea.addEventListener('input', () => {
        this.segments[index]!.text = textarea.value;
        this.onChange(this.getText());
      });
      article.querySelector('[data-seek]')?.addEventListener('click', () => {
        this.audio.currentTime = segment.start;
        void this.audio.play();
        this.updateActiveSegment();
      });
      article.querySelector('[data-split]')?.addEventListener('click', () => {
        const updated = splitSegment(this.segments, index, textarea.selectionStart ?? 0);
        if (updated === this.segments) return;
        this.segments = updated;
        this.renderContent(index + 1);
      });
      article.querySelector('[data-merge]')?.addEventListener('click', () => {
        this.segments = mergeWithPrevious(this.segments, index);
        this.renderContent(index - 1);
      });
      list.append(article);
    });
    this.onChange(this.getText());
    this.updateActiveSegment();
    if (focusIndex !== undefined) {
      list
        .querySelectorAll<HTMLTextAreaElement>('[data-segment-text]')
        .item(Math.max(0, Math.min(focusIndex, this.segments.length - 1)))
        .focus();
    }
  }

  private updateActiveSegment(): void {
    const active = activeSegmentIndex(this.segments, this.audio.currentTime);
    this.root.querySelectorAll<HTMLElement>('[data-segment-index]').forEach((segment, index) => {
      segment.classList.toggle('active', index === active);
      const seek = segment.querySelector('[data-seek]');
      if (index === active) seek?.setAttribute('aria-current', 'true');
      else seek?.removeAttribute('aria-current');
    });
  }
}
