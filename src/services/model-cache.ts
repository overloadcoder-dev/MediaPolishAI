import { MODEL_CACHE_PREFIXES } from '../config/models.config';

export async function estimateStorage(): Promise<{ usage?: number; quota?: number }> {
  return navigator.storage?.estimate ? navigator.storage.estimate() : {};
}

export async function clearKnownModelCaches(): Promise<number> {
  if (!('caches' in window)) return 0;
  let removed = 0;
  for (const cacheName of await caches.keys()) {
    const cache = await caches.open(cacheName);
    for (const request of await cache.keys()) {
      if (MODEL_CACHE_PREFIXES.some((prefix) => request.url.startsWith(prefix))) {
        if (await cache.delete(request)) removed += 1;
      }
    }
  }
  return removed;
}
