import { describe, expect, it } from 'vitest';
import { validateAudioFile, validateImageSignature } from '../../src/services/file-validation';

const file = (bytes: number[], name: string, type: string) =>
  new File([new Uint8Array(bytes)], name, { type });

describe('file validation', () => {
  it('accepts matching PNG magic bytes', async () => {
    await expect(
      validateImageSignature(
        file([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'image.PNG', 'image/png'),
      ),
    ).resolves.toBeUndefined();
  });
  it('rejects mismatched signatures and unsupported extensions', async () => {
    await expect(
      validateImageSignature(file([1, 2, 3], 'image.png', 'image/png')),
    ).rejects.toMatchObject({ code: 'signature-mismatch' });
    await expect(
      validateImageSignature(file([0x3c], 'shape.svg', 'image/svg+xml')),
    ).rejects.toMatchObject({ code: 'signature-mismatch' });
  });
  it('accepts candidate audio and rejects unrelated files', () => {
    expect(() => validateAudioFile(file([1], 'voice.mp3', 'audio/mpeg'))).not.toThrow();
    expect(() => validateAudioFile(file([1], 'notes.txt', 'text/plain'))).toThrow();
  });
});
