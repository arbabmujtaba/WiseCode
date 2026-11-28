// Records the microphone to a 16 kHz mono 16-bit WAV file, reusing the voice tutor's
// AudioWorklet capture (MicCapture). WAV is accepted by Gemini everywhere, unlike
// MediaRecorder formats, which differ per browser.
import { MicCapture } from './voiceAudio';

export const SAMPLE_RATE = 16000;

export const encodeWav = (chunks, sampleCount) => {
  const dataBytes = sampleCount * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const ascii = (offset, s) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  const out = new Uint8Array(buffer, 44);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(new Uint8Array(chunk), offset);
    offset += chunk.byteLength;
  }
  return new Blob([buffer], { type: 'audio/wav' });
};

export class WavRecorder {
  /**
   * @param onTick  (seconds) => void, called as audio arrives
   * @param onLimit () => void, called once when maxSeconds is reached
   */
  constructor({ maxSeconds = 180, onTick, onLimit, onEnded } = {}) {
    this.maxSeconds = maxSeconds;
    this.onTick = onTick;
    this.onLimit = onLimit;
    this.onEnded = onEnded;
    this.chunks = [];
    this.samples = 0;
    this.limitHit = false;
  }

  async start() {
    this.mic = new MicCapture({
      onChunk: (pcm) => {
        if (this.limitHit) return;
        this.chunks.push(pcm);
        this.samples += pcm.byteLength / 2;
        const seconds = this.samples / SAMPLE_RATE;
        this.onTick?.(seconds);
        if (seconds >= this.maxSeconds) {
          this.limitHit = true;
          this.onLimit?.();
        }
      },
    });
    this.mic.onEnded = () => this.onEnded?.();
    await this.mic.start();
  }

  get analyser() {
    return this.mic?.analyser;
  }

  get seconds() {
    return this.samples / SAMPLE_RATE;
  }

  setPaused(paused) {
    this.mic?.setMuted(paused);
  }

  // Stops the microphone and returns the recording as a WAV Blob.
  async stop() {
    await this.mic?.stop();
    this.mic = null;
    return encodeWav(this.chunks, this.samples);
  }

  async cancel() {
    await this.mic?.stop();
    this.mic = null;
    this.chunks = [];
    this.samples = 0;
  }
}
