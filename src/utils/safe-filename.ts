const extensionPattern = /\.[^.]+$/;

export function normalizeExtension(name: string): string {
  return name.match(extensionPattern)?.[0].slice(1).toLowerCase() ?? '';
}

export function safeStem(name: string): string {
  return (
    name
      .replace(extensionPattern, '')
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'media'
  );
}

export function outputFilename(name: string, suffix: string, extension: string): string {
  const cleanSuffix = suffix.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${safeStem(name)}${cleanSuffix ? `-${cleanSuffix}` : ''}.${extension.toLowerCase()}`;
}
