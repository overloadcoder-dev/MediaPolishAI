import { siteConfig } from '../config/site.config';

export function renderAdSlot(kind: 'model' | 'result'): string {
  const slot = kind === 'model' ? siteConfig.ads.modelSlot : siteConfig.ads.resultSlot;
  if (!siteConfig.ads.enabled || !siteConfig.ads.clientId || !slot)
    return '<aside class="ad-slot" aria-label="Advertisement">Advertisement</aside>';
  return `<aside class="ad-slot" aria-label="Advertisement"><ins class="adsbygoogle" data-ad-client="${siteConfig.ads.clientId}" data-ad-slot="${slot}" data-ad-format="auto" data-full-width-responsive="true"></ins></aside>`;
}

export function initializeAds(): void {
  if (!siteConfig.ads.enabled || !siteConfig.ads.clientId) return;
  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(siteConfig.ads.clientId)}`;
  script.addEventListener('load', () => {
    document.querySelectorAll('.adsbygoogle').forEach(() => {
      (window as typeof window & { adsbygoogle?: unknown[] }).adsbygoogle ??= [];
      (window as typeof window & { adsbygoogle: unknown[] }).adsbygoogle.push({});
    });
  });
  document.head.append(script);
}
