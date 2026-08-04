export const limits = {
  image: { bytes: 20 * 1024 * 1024, pixels: 25_000_000 },
  audio: { bytes: 50 * 1024 * 1024, seconds: 20 * 60, warningSeconds: 10 * 60 },
} as const;
