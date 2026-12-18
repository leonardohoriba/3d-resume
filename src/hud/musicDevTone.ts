/**
 * Development only: a short generated loop that stands in for the music track, so the player can
 * be tried with `?music` before a real CC0 track exists. `./music.ts` imports it only when
 * `import.meta.env.DEV` is true, so production builds never contain it. No audio file is stored
 * anywhere: the loop is synthesized into a WAV blob at runtime.
 */

import type { MusicTrack } from '../content/music';

const RATE = 22_050;
/** A slow four-chord loop, one chord every two seconds, as frequencies in Hz. */
const CHORDS = [
  [261.63, 329.63, 392.0],
  [220.0, 261.63, 329.63],
  [174.61, 220.0, 261.63],
  [196.0, 246.94, 293.66],
];
const CHORD_SECONDS = 2;

/** Renders the loop as 16-bit mono PCM samples. */
export function renderDevTone(rate = RATE): Int16Array {
  const length = Math.round(CHORDS.length * CHORD_SECONDS * rate);
  const samples = new Int16Array(length);
  const chordLength = CHORD_SECONDS * rate;
  for (let i = 0; i < length; i++) {
    const chord = CHORDS[Math.floor(i / chordLength)] ?? [];
    const local = (i % chordLength) / rate;
    // Each chord plucks its notes in turn, a quarter second apart, and fades.
    let value = 0;
    chord.forEach((frequency, n) => {
      const t = local - n * 0.25;
      if (t < 0) return;
      const envelope = Math.min(1, t / 0.02) * Math.exp(-t * 1.6);
      const phase = 2 * Math.PI * frequency * (i / rate);
      value += envelope * (Math.sin(phase) + 0.25 * Math.sin(2 * phase));
    });
    samples[i] = Math.round(Math.max(-1, Math.min(1, value * 0.22)) * 32_767);
  }
  return samples;
}

/** Wraps PCM samples in a WAV file. */
export function wavBytes(samples: Int16Array, rate = RATE): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string): void => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  return buffer;
}

/** The test track. Its URL is a blob that lives as long as the page. */
export function devToneTrack(): MusicTrack {
  const blob = new Blob([wavBytes(renderDevTone())], { type: 'audio/wav' });
  return {
    src: URL.createObjectURL(blob),
    title: 'Test tone (development only)',
    artist: 'Generated in the browser',
    license: 'No track chosen yet',
    // No source: the player hides the link.
    sourceUrl: '',
  };
}
