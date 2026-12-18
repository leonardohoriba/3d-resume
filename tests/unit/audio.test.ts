import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager, MASTER_VOLUME } from '../../src/room/audio/AudioManager';
import { POP, pop, WHOOSH, whoosh } from '../../src/room/audio/sfx';

/** A parameter that records its automation. */
class FakeParam {
  value = 0;
  readonly events: Array<[string, number, number]> = [];
  setValueAtTime(value: number, time: number) {
    this.events.push(['set', value, time]);
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.events.push(['exp', value, time]);
    return this;
  }
}

class FakeNode {
  readonly connections: unknown[] = [];
  connect(target: unknown) {
    this.connections.push(target);
    return target;
  }
  disconnect() {}
}

class FakeSource extends FakeNode {
  type = '';
  buffer: unknown = null;
  loop = false;
  readonly frequency = new FakeParam();
  onended: (() => void) | null = null;
  started: number | null = null;
  stopped: number | null = null;
  start(at: number) {
    this.started = at;
  }
  stop(at: number) {
    this.stopped = at;
  }
}

/** Enough of `AudioContext` for the manager and the effects. */
class FakeContext {
  state: AudioContextState = 'running';
  currentTime = 2;
  sampleRate = 8000;
  readonly destination = new FakeNode();
  readonly created: unknown[] = [];
  closed = false;
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  createGain() {
    const node = Object.assign(new FakeNode(), { gain: new FakeParam() });
    this.created.push(node);
    return node;
  }
  createOscillator() {
    const node = new FakeSource();
    this.created.push(node);
    return node;
  }
  createBufferSource() {
    return this.createOscillator();
  }
  createBiquadFilter() {
    const node = Object.assign(new FakeNode(), {
      type: '',
      Q: new FakeParam(),
      frequency: new FakeParam(),
    });
    this.created.push(node);
    return node;
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
  async close() {
    this.closed = true;
  }
}

const asContext = (fake: FakeContext) => fake as unknown as AudioContext;

describe('AudioManager', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates nothing until a sound plays, then one context for every sound', () => {
    const fake = new FakeContext();
    const createContext = vi.fn(() => asContext(fake));
    const audio = new AudioManager({ muted: { value: false }, createContext, gestureTarget: null });
    expect(audio.state).toBe('idle');
    expect(createContext).not.toHaveBeenCalled();

    audio.play('pop');
    audio.play('pop', { pitch: 0.8 });
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(audio.state).toBe('running');
    expect(audio.played).toBe(2);
    const master = fake.created[0] as unknown as { gain: FakeParam; connections: unknown[] };
    expect(master.gain.value).toBe(MASTER_VOLUME);
    expect(master.connections).toEqual([fake.destination]);
  });

  it('stays silent while muted, without even creating the context', () => {
    const muted = { value: true };
    const createContext = vi.fn(() => asContext(new FakeContext()));
    const audio = new AudioManager({ muted, createContext, gestureTarget: null });
    audio.play('pop');
    audio.play('whoosh');
    expect(createContext).not.toHaveBeenCalled();
    expect(audio.played).toBe(0);

    muted.value = false;
    audio.play('pop');
    expect(audio.played).toBe(1);
  });

  it('creates the context on the first gesture that lets audio start', () => {
    const target = new EventTarget();
    const fake = new FakeContext();
    const createContext = vi.fn(() => asContext(fake));
    const audio = new AudioManager({
      muted: { value: false },
      createContext,
      gestureTarget: target,
    });

    // A touch only activates on release, and Escape never does.
    target.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(createContext).not.toHaveBeenCalled();

    target.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch' }));
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(audio.state).toBe('running');

    // Running: it stopped listening.
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(createContext).toHaveBeenCalledTimes(1);
  });

  it('waits for a gesture after unmuting when muted at first', () => {
    const target = new EventTarget();
    const muted = { value: true };
    const createContext = vi.fn(() => asContext(new FakeContext()));
    new AudioManager({ muted, createContext, gestureTarget: target });
    target.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' }));
    expect(createContext).not.toHaveBeenCalled();
    muted.value = false;
    target.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' }));
    expect(createContext).toHaveBeenCalledTimes(1);
  });

  it('resumes a suspended context', () => {
    const fake = new FakeContext();
    fake.state = 'suspended';
    const audio = new AudioManager({
      muted: { value: false },
      createContext: () => asContext(fake),
      gestureTarget: null,
    });
    audio.play('pop');
    expect(fake.resume).toHaveBeenCalledTimes(1);
  });

  it('is a quiet no-op without Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined);
    const target = new EventTarget();
    const remove = vi.spyOn(target, 'removeEventListener');
    const audio = new AudioManager({ muted: { value: false }, gestureTarget: target });
    expect(() => audio.play('pop')).not.toThrow();
    expect(() => audio.play('whoosh')).not.toThrow();
    expect(audio.state).toBe('unavailable');
    expect(audio.played).toBe(0);
    expect(remove).toHaveBeenCalled();
    expect(() => audio.dispose()).not.toThrow();
  });

  it('never throws when the browser refuses the context or an effect fails', () => {
    const refusing = new AudioManager({
      muted: { value: false },
      createContext: () => {
        throw new DOMException('Not allowed', 'NotAllowedError');
      },
      gestureTarget: null,
    });
    expect(() => refusing.play('pop')).not.toThrow();
    expect(refusing.state).toBe('unavailable');

    const fake = new FakeContext();
    fake.createOscillator = () => {
      throw new Error('broken');
    };
    const broken = new AudioManager({
      muted: { value: false },
      createContext: () => asContext(fake),
      gestureTarget: null,
    });
    expect(() => broken.play('pop')).not.toThrow();
    expect(broken.played).toBe(0);
  });

  it('closes the context on dispose', () => {
    const fake = new FakeContext();
    const audio = new AudioManager({
      muted: { value: false },
      createContext: () => asContext(fake),
      gestureTarget: null,
    });
    audio.play('pop');
    audio.dispose();
    expect(fake.closed).toBe(true);
    expect(audio.state).toBe('idle');
  });
});

describe('sound effects', () => {
  it('pop: a short tone whose pitch drops, under a fast envelope', () => {
    const fake = new FakeContext();
    const out = new FakeNode();
    pop(asContext(fake), out as unknown as AudioNode, 1, { pitch: 2 });
    const [tone, envelope] = fake.created as unknown as [FakeSource, { gain: FakeParam }];
    expect(tone.type).toBe('triangle');
    expect(tone.frequency.events).toEqual([
      ['set', POP.startHz * 2, 1],
      ['exp', POP.endHz * 2, 1 + POP.drop],
    ]);
    expect(envelope.gain.events.at(-1)?.[2]).toBeCloseTo(1 + POP.length);
    expect(tone.started).toBe(1);
    expect((tone.stopped ?? 0) - 1).toBeLessThan(0.15);
  });

  it('whoosh: filtered noise sweeping up and back down', () => {
    const fake = new FakeContext();
    const out = new FakeNode();
    whoosh(asContext(fake), out as unknown as AudioNode, 0, { duration: 1 });
    const [source, filter] = fake.created as unknown as [
      FakeSource,
      { type: string; frequency: FakeParam },
    ];
    expect(source.loop).toBe(true);
    expect(source.buffer).not.toBeNull();
    expect(filter.type).toBe('bandpass');
    const sweep = filter.frequency.events.map(([, value]) => value);
    expect(sweep).toEqual([WHOOSH.lowHz, WHOOSH.highHz, WHOOSH.endHz]);
    expect(source.stopped).toBeGreaterThanOrEqual(1);
  });
});
