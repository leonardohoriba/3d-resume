/**
 * Sound effects, synthesized with Web Audio: no audio files to download.
 *
 * - `pop`: a short triangle tone whose pitch drops fast, under a percussive envelope. The keycaps
 *   play it; `pitch` shifts it (a wider key sounds lower).
 * - `whoosh`: white noise through a band-pass filter that sweeps up and back down, under a slow
 *   swell. Meant for the camera flight into the screen.
 *
 * Each effect builds its own short-lived nodes, starts them at `at` (in the context's time) and
 * disconnects them when they end.
 */

export type SoundName = 'pop' | 'whoosh';

export interface SoundOptions {
  /** Frequency multiplier. 1 is the effect's own pitch. */
  pitch?: number;
  /** Peak gain before the master volume, 0 to 1. */
  gain?: number;
  /** Seconds; only `whoosh` uses it. */
  duration?: number;
}

export type SoundEffect = (
  context: BaseAudioContext,
  output: AudioNode,
  at: number,
  options?: SoundOptions,
) => void;

/** Envelopes ramp exponentially, which cannot reach zero: this is silence. */
const SILENT = 0.0001;

export const POP = {
  startHz: 720,
  endHz: 240,
  /** Seconds for the pitch to drop. */
  drop: 0.055,
  attack: 0.004,
  length: 0.09,
  gain: 0.5,
} as const;

export const WHOOSH = {
  duration: 1.2,
  lowHz: 260,
  highHz: 2400,
  endHz: 520,
  /** Fraction of the duration at which the sweep and the swell peak. */
  peak: 0.5,
  q: 0.9,
  gain: 0.32,
} as const;

/** One second of white noise per context, shared by every whoosh. */
const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function noise(context: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(context, buffer);
  }
  return buffer;
}

export const pop: SoundEffect = (context, output, at, options = {}) => {
  const pitch = options.pitch ?? 1;
  const peak = Math.max(options.gain ?? POP.gain, SILENT * 2);

  const tone = context.createOscillator();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(POP.startHz * pitch, at);
  tone.frequency.exponentialRampToValueAtTime(POP.endHz * pitch, at + POP.drop);

  const envelope = context.createGain();
  envelope.gain.setValueAtTime(SILENT, at);
  envelope.gain.exponentialRampToValueAtTime(peak, at + POP.attack);
  envelope.gain.exponentialRampToValueAtTime(SILENT, at + POP.length);

  tone.connect(envelope);
  envelope.connect(output);
  tone.onended = () => {
    tone.disconnect();
    envelope.disconnect();
  };
  tone.start(at);
  tone.stop(at + POP.length + 0.01);
};

export const whoosh: SoundEffect = (context, output, at, options = {}) => {
  const duration = Math.max(options.duration ?? WHOOSH.duration, 0.1);
  const pitch = options.pitch ?? 1;
  const peak = Math.max(options.gain ?? WHOOSH.gain, SILENT * 2);
  const top = at + duration * WHOOSH.peak;
  const end = at + duration;

  const source = context.createBufferSource();
  source.buffer = noise(context);
  source.loop = true;

  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(WHOOSH.q, at);
  filter.frequency.setValueAtTime(WHOOSH.lowHz * pitch, at);
  filter.frequency.exponentialRampToValueAtTime(WHOOSH.highHz * pitch, top);
  filter.frequency.exponentialRampToValueAtTime(WHOOSH.endHz * pitch, end);

  const envelope = context.createGain();
  envelope.gain.setValueAtTime(SILENT, at);
  envelope.gain.exponentialRampToValueAtTime(peak, top);
  envelope.gain.exponentialRampToValueAtTime(SILENT, end);

  source.connect(filter);
  filter.connect(envelope);
  envelope.connect(output);
  source.onended = () => {
    source.disconnect();
    filter.disconnect();
    envelope.disconnect();
  };
  source.start(at);
  source.stop(end + 0.02);
};

export const SOUNDS: Readonly<Record<SoundName, SoundEffect>> = { pop, whoosh };
