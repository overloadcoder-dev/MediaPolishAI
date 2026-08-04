export interface TranscriptChunk {
  text: string;
  timestamp: [number, number | null];
}

function validChunks(chunks: TranscriptChunk[]): TranscriptChunk[] {
  let previous = -1;
  return chunks.filter(({ timestamp: [start, end] }) => {
    const valid =
      Number.isFinite(start) &&
      end !== null &&
      Number.isFinite(end) &&
      start >= previous &&
      end >= start;
    if (valid) previous = end;
    return valid;
  });
}

function clock(value: number, decimal: ',' | '.'): string {
  const ms = Math.round(value * 1000);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}${decimal}${String(millis).padStart(3, '0')}`;
}

export function toSrt(chunks: TranscriptChunk[]): string {
  return validChunks(chunks)
    .map(
      (chunk, index) =>
        `${index + 1}\n${clock(chunk.timestamp[0], ',')} --> ${clock(chunk.timestamp[1]!, ',')}\n${chunk.text.trim()}\n`,
    )
    .join('\n');
}

export function toVtt(chunks: TranscriptChunk[]): string {
  return `WEBVTT\n\n${validChunks(chunks)
    .map(
      (chunk) =>
        `${clock(chunk.timestamp[0], '.')} --> ${clock(chunk.timestamp[1]!, '.')}\n${chunk.text.trim()}\n`,
    )
    .join('\n')}`;
}
