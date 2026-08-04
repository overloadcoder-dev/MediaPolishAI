export interface FileProgress {
  loaded?: number;
  total?: number;
}

export function aggregateProgress(files: Iterable<FileProgress>): {
  loaded: number;
  total?: number;
  percent?: number;
} {
  let loaded = 0;
  let total = 0;
  let trustworthy = true;
  let count = 0;
  for (const file of files) {
    count += 1;
    loaded += file.loaded ?? 0;
    if (!file.total || file.total <= 0) trustworthy = false;
    else total += file.total;
  }
  return trustworthy && count > 0
    ? { loaded, total, percent: Math.min(100, (loaded / total) * 100) }
    : { loaded };
}
