export const siteConfig = {
  name: 'MediaPolish AI',
  baseUrl: import.meta.env.VITE_SITE_URL || 'https://example.com',
  description: 'Private browser AI tools for local background removal and audio transcription.',
  socialImage: '/social-card.svg',
  locale: 'en_US',
  author: 'MediaPolish AI',
  ads: {
    enabled: import.meta.env.VITE_ENABLE_ADS === 'true',
    clientId: import.meta.env.VITE_ADSENSE_CLIENT_ID || '',
    modelSlot: import.meta.env.VITE_ADSENSE_MODEL_SLOT_ID || '',
    resultSlot: import.meta.env.VITE_ADSENSE_RESULT_SLOT_ID || '',
  },
  canonical: (path: string) =>
    new URL(path, import.meta.env.VITE_SITE_URL || 'https://example.com').href,
} as const;
