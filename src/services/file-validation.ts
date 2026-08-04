import { limits } from '../config/limits.config';
import { normalizeExtension } from '../utils/safe-filename';

export class ValidationError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const imageTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};
const audioExtensions = new Set(['wav', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'webm', 'flac']);

export async function validateImageSignature(file: File): Promise<void> {
  if (file.size > limits.image.bytes)
    throw new ValidationError(
      'file-too-large',
      'Choose an image smaller than 20 MB. Your file stayed on this device.',
    );
  const extension = normalizeExtension(file.name);
  const expected = imageTypes[extension];
  if (!expected || file.type !== expected)
    throw new ValidationError(
      'signature-mismatch',
      'The image type does not match its filename or is unsupported. Choose a JPEG, PNG, or still WebP.',
    );
  const bytes = new Uint8Array(await file.slice(0, 65_536).arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const webp =
    new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
    new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP';
  if (
    (expected === 'image/jpeg' && !jpeg) ||
    (expected === 'image/png' && !png) ||
    (expected === 'image/webp' && !webp)
  )
    throw new ValidationError(
      'signature-mismatch',
      'The file signature does not match its declared image type. Your file stayed on this device.',
    );
  if (expected === 'image/webp') {
    const chunks = new TextDecoder('latin1').decode(bytes);
    if (chunks.includes('ANIM') || chunks.includes('ANMF')) {
      throw new ValidationError(
        'animated-image',
        'Animated WebP is not supported. Choose a still JPEG, PNG, or WebP. Your file stayed on this device.',
      );
    }
  }
}

export async function getImageDimensions(url: string): Promise<{ width: number; height: number }> {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new ValidationError(
      'corrupt-image',
      'This image could not be decoded. Try another JPEG, PNG, or still WebP.',
    );
  }
  if (image.naturalWidth * image.naturalHeight > limits.image.pixels)
    throw new ValidationError(
      'dimensions-too-large',
      'Choose an image no larger than 25 megapixels. Your file stayed on this device.',
    );
  return { width: image.naturalWidth, height: image.naturalHeight };
}

export function validateAudioFile(file: File): void {
  if (file.size > limits.audio.bytes)
    throw new ValidationError(
      'file-too-large',
      'Choose an audio file smaller than 50 MB. Your file stayed on this device.',
    );
  const extension = normalizeExtension(file.name);
  if (!file.type.startsWith('audio/') && !audioExtensions.has(extension))
    throw new ValidationError(
      'unsupported-audio',
      'Choose a common audio file. Actual codec support depends on your browser.',
    );
}
