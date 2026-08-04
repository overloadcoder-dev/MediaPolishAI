import { limits } from '../config/limits.config';
import { ValidationError } from './file-validation';

export interface DecodedAudio {
  samples: Float32Array;
  duration: number;
  sampleRate: number;
}

export async function decodeAudio(file: File): Promise<DecodedAudio> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration > limits.audio.seconds)
      throw new ValidationError(
        'duration-too-long',
        'Choose audio no longer than 20 minutes. Your file stayed on this device.',
      );
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16_000), 16_000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return {
      samples: rendered.getChannelData(0).slice(),
      duration: decoded.duration,
      sampleRate: 16_000,
    };
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError(
      'decode-failed',
      'This browser could not decode the audio codec. Try WAV or MP3, or a shorter lower-bitrate file.',
    );
  } finally {
    void context.close();
  }
}
