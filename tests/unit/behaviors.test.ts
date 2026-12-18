import { signal } from '@preact/signals-core';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BEHAVIORS, createBehaviors } from '../../src/room/behaviors';
import { focusScreen } from '../../src/room/behaviors/focusScreen';
import { HOVER_SCALE, hoverScale } from '../../src/room/behaviors/hoverScale';
import { PRESS_KEY, pressKey } from '../../src/room/behaviors/pressKey';
import { SWIVEL, swivel, swivelAngle } from '../../src/room/behaviors/swivel';
import { toggleMusic } from '../../src/room/behaviors/toggleMusic';
import type { BehaviorContext } from '../../src/room/behaviors/types';
import { ROOM_BEHAVIORS } from '../../src/room/contract';
import { AmbientMotion } from '../../src/room/core/AmbientMotion';
import { qualityProfile } from '../../src/room/core/quality';
import { type AmbientUpdater, type FrameUpdater, Ticker } from '../../src/room/core/Ticker';

/** A ticker driven by hand: `step(delta)` runs one frame. */
class FakeTicker {
  readonly updaters = new Set<FrameUpdater>();
  readonly ambient = new Set<AmbientUpdater>();
  requests = 0;
  elapsed = 0;

  add(updater: FrameUpdater): () => void {
    this.updaters.add(updater);
    return () => this.updaters.delete(updater);
  }

  addAmbient(updater: AmbientUpdater): () => void {
    this.ambient.add(updater);
    return () => this.ambient.delete(updater);
  }

  requestFrame(): void {
    this.requests += 1;
  }

  /** Runs one frame. Returns whether an updater wants another. */
  step(delta: number): boolean {
    this.elapsed += delta;
    let more = false;
    for (const update of this.updaters) {
      if (update(delta, this.elapsed) === true) more = true;
    }
    for (const update of this.ambient) update(delta, this.elapsed);
    return more;
  }

  /** Runs frames of `delta` seconds for `seconds`. Returns whether the last wanted another. */
  run(seconds: number, delta = 1 / 60): boolean {
    let more = false;
    for (let t = 0; t < seconds - 1e-9; t += delta) more = this.step(delta);
    return more;
  }
}

function setup(options: { music?: boolean; reducedMotion?: boolean } = {}) {
  const ticker = new FakeTicker();
  const reducedMotion = signal(options.reducedMotion ?? false);
  const ambient = new AmbientMotion(ticker, reducedMotion);
  const audio = { play: vi.fn() };
  const invalidateShadows = vi.fn();
  const callbacks = { onScreenActivate: vi.fn(), onMusicToggle: vi.fn() };
  const ctx: BehaviorContext = {
    ticker,
    ambient,
    audio,
    invalidateShadows,
    callbacks,
    features: { music: options.music ?? false, terminal: true },
    quality: qualityProfile('high', false),
    backdropPhoto: null,
    loadTexture: vi.fn(),
  };
  return { ctx, ticker, reducedMotion, ambient, audio, invalidateShadows, callbacks };
}

/** An interactive node with its mesh on a child, as in the room GLB. */
function node(name: string, castShadow = false): Group {
  const group = new Group();
  group.name = name;
  group.position.set(1, 0.7, 0.7);
  const mesh = new Mesh(new BoxGeometry(0.02, 0.01, 0.02), new MeshLambertMaterial());
  mesh.castShadow = castShadow;
  group.add(mesh);
  return group;
}

describe('pressKey', () => {
  const travel = 0.0035;
  const make = (code = 'KeyC') => {
    const env = setup();
    const keycap = node('KeyC');
    const rest = keycap.position.clone();
    const key = pressKey(
      { node: keycap, behavior: 'pressKey', params: { code: code as 'KeyC', travel }, label: null },
      env.ctx,
    );
    const state = () => key.inspect?.() as { phase: string; depth: number; presses: number };
    return { ...env, keycap, rest, key, state };
  };

  it('taps on click: down in 70 ms, then back up past rest and settled in 120 ms', () => {
    const { key, keycap, rest, ticker, state, audio } = make();
    const requests = ticker.requests;
    key.onClick?.({ pointerType: 'mouse' });
    expect(ticker.requests).toBe(requests + 1);
    expect(audio.play).toHaveBeenCalledWith('pop', { pitch: 1 });

    expect(ticker.step(PRESS_KEY.down / 2)).toBe(true);
    expect(state().phase).toBe('down');
    expect(state().depth).toBeGreaterThan(0.5);
    expect(state().depth).toBeLessThan(1);
    expect(keycap.position.y).toBeLessThan(rest.y);

    ticker.step(PRESS_KEY.down / 2);
    expect(state().presses).toBe(1);
    expect(keycap.position.y).toBeCloseTo(rest.y - travel, 9);
    expect(state().phase).toBe('up');

    // Halfway up the keycap overshoots above rest.
    ticker.step(PRESS_KEY.up / 2);
    expect(keycap.position.y).toBeGreaterThan(rest.y);
    expect(keycap.position.y - rest.y).toBeLessThan(travel * 0.15);

    expect(ticker.step(PRESS_KEY.up / 2)).toBe(false);
    expect(state().phase).toBe('idle');
    expect(keycap.position.equals(rest)).toBe(true);
  });

  it('ignores a click while already going down', () => {
    const { key, ticker, state, audio } = make();
    key.onClick?.({ pointerType: 'mouse' });
    ticker.step(0.02);
    key.onClick?.({ pointerType: 'mouse' });
    ticker.run(0.3);
    expect(state().presses).toBe(1);
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it('holds down while the physical key is held, and ignores other keys and repeats', () => {
    const { key, keycap, rest, ticker, state, audio } = make();
    key.onKey?.('KeyV', true);
    expect(state().phase).toBe('idle');

    key.onKey?.('KeyC', true);
    ticker.run(0.5);
    expect(state().phase).toBe('held');
    expect(keycap.position.y).toBeCloseTo(rest.y - travel, 9);
    // A held key needs no frames.
    expect(ticker.step(1 / 60)).toBe(false);

    key.onKey?.('KeyC', true);
    expect(audio.play).toHaveBeenCalledTimes(1);

    key.onKey?.('KeyC', false);
    ticker.run(0.2);
    expect(state().phase).toBe('idle');
    expect(state().presses).toBe(1);
    expect(keycap.position.equals(rest)).toBe(true);
  });

  it('reaches the bottom even when the key is released at once', () => {
    const { key, ticker, state } = make();
    key.onKey?.('KeyC', true);
    key.onKey?.('KeyC', false);
    ticker.step(PRESS_KEY.down);
    expect(state().presses).toBe(1);
    ticker.run(0.2);
    expect(state().phase).toBe('idle');
  });

  it('presses the Ctrl keycap with either Ctrl key, a little lower in pitch', () => {
    const { key, ticker, state, audio } = make('ControlLeft');
    key.onKey?.('ControlRight', true);
    ticker.run(0.1);
    expect(state().phase).toBe('held');
    expect(audio.play).toHaveBeenCalledWith('pop', { pitch: expect.any(Number) });
    expect(audio.play.mock.calls[0]?.[1]?.pitch).toBeLessThan(1);
  });

  it('sinks along the local -Y of a turned keycap', () => {
    const env = setup();
    const keycap = node('KeyV');
    keycap.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const rest = keycap.position.clone();
    const key = pressKey(
      { node: keycap, behavior: 'pressKey', params: { code: 'KeyV', travel }, label: null },
      env.ctx,
    );
    key.onKey?.('KeyV', true);
    env.ticker.run(0.1);
    // Local -Y turned 90° around Z points along +X.
    expect(keycap.position.x - rest.x).toBeCloseTo(travel, 9);
    expect(keycap.position.y).toBeCloseTo(rest.y, 9);
  });

  it('never redraws the shadow map', () => {
    const { key, ticker, invalidateShadows } = make();
    key.onClick?.({ pointerType: 'mouse' });
    ticker.run(0.5);
    expect(invalidateShadows).not.toHaveBeenCalled();
  });
});

describe('hoverScale', () => {
  const make = (castShadow = true) => {
    const env = setup();
    const prop = node('Mug', castShadow);
    const behavior = hoverScale(
      { node: prop, behavior: 'hoverScale', params: { scale: 1.12 }, label: 'Mug' },
      env.ctx,
    );
    const scale = () => behavior.inspect?.()?.scale as number;
    return { ...env, prop, behavior, scale };
  };

  it('grows to `scale` on hover without overshooting, settles exactly and stops', () => {
    const { behavior, prop, ticker, scale, invalidateShadows } = make();
    const requests = ticker.requests;
    behavior.onHoverEnter?.();
    expect(ticker.requests).toBe(requests + 1);
    let peak = 1;
    let frames = 0;
    while (ticker.step(1 / 60)) {
      peak = Math.max(peak, scale());
      frames += 1;
      expect(frames).toBeLessThan(60);
    }
    // Settled within half a second, never past the target.
    expect(frames * (1 / 60)).toBeLessThan(0.5);
    expect(peak).toBeLessThanOrEqual(1.12);
    expect(scale()).toBe(1.12);
    expect(prop.scale.toArray()).toEqual([1.12, 1.12, 1.12]);
    expect(invalidateShadows).toHaveBeenCalledTimes(1);
  });

  it('shrinks back on leave, from wherever it was', () => {
    const { behavior, prop, ticker, invalidateShadows } = make();
    behavior.onHoverEnter?.();
    ticker.run(0.05);
    behavior.onHoverLeave?.();
    ticker.run(1);
    expect(prop.scale.toArray()).toEqual([1, 1, 1]);
    expect(invalidateShadows).toHaveBeenCalledTimes(1);
  });

  it('converges at any frame rate', () => {
    for (const delta of [1 / 30, 1 / 144, 0.1]) {
      const { behavior, ticker, scale } = make();
      behavior.onHoverEnter?.();
      ticker.run(1, delta);
      expect(scale()).toBe(1.12);
    }
  });

  it('pulses on a tap, since touch has no hover', () => {
    const { behavior, ticker, scale } = make();
    behavior.onClick?.({ pointerType: 'mouse' });
    expect(ticker.step(1 / 60)).toBe(false);
    behavior.onClick?.({ pointerType: 'touch' });
    ticker.run(HOVER_SCALE.tapHold * 0.9);
    expect(scale()).toBeGreaterThan(1.1);
    ticker.run(1);
    expect(scale()).toBe(1);
  });

  it('leaves the shadow map alone when the prop casts no shadow', () => {
    const { behavior, ticker, invalidateShadows } = make(false);
    behavior.onHoverEnter?.();
    ticker.run(1);
    expect(invalidateShadows).not.toHaveBeenCalled();
  });
});

describe('swivel', () => {
  const make = (reduced = false) => {
    const env = setup({ reducedMotion: reduced });
    const chair = node('Chair', true);
    chair.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -1.8);
    const rest = chair.quaternion.clone();
    const behavior = swivel(
      { node: chair, behavior: 'swivel', params: { maxAngle: 0.5 }, label: 'Chair' },
      env.ctx,
    );
    const angle = () => behavior.inspect?.()?.angle as number;
    return { ...env, chair, rest, behavior, angle };
  };

  it('sways around its vertical axis, within maxAngle, starting from rest', () => {
    const { chair, rest, ticker, angle } = make();
    expect(ticker.ambient.size).toBe(1);
    ticker.step(1 / 60);
    expect(Math.abs(angle())).toBeLessThan(0.001);
    let low = 0;
    let high = 0;
    for (let i = 0; i < SWIVEL.period * 60 * 2; i++) {
      ticker.step(1 / 60);
      low = Math.min(low, angle());
      high = Math.max(high, angle());
    }
    expect(high).toBeGreaterThan(0.49);
    expect(high).toBeLessThanOrEqual(0.5);
    expect(low).toBeLessThan(-0.49);
    // The turn is a yaw on top of the rest orientation.
    const expected = rest
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle()));
    expect(chair.quaternion.angleTo(expected)).toBeLessThan(1e-6);
    expect(swivelAngle(0.5, 0)).toBe(0);
  });

  it('redraws its shadow at a throttled rate', () => {
    const { ticker, invalidateShadows } = make();
    ticker.run(SWIVEL.rampUp);
    invalidateShadows.mockClear();
    ticker.run(SWIVEL.period);
    const perSecond = invalidateShadows.mock.calls.length / SWIVEL.period;
    expect(perSecond).toBeGreaterThan(3);
    expect(perSecond).toBeLessThanOrEqual(1 / SWIVEL.shadowInterval);
  });

  it('stays still under reduced motion, and keeps nothing rendering', () => {
    const { chair, rest, ticker, angle, ambient } = make(true);
    expect(ticker.ambient.size).toBe(0);
    expect(ambient.running).toBe(false);
    ticker.run(5);
    expect(angle()).toBe(0);
    expect(chair.quaternion.equals(rest)).toBe(true);
  });

  it('goes back to rest when reduced motion turns on, and restarts smoothly when it turns off', () => {
    const { chair, rest, ticker, angle, reducedMotion, invalidateShadows } = make();
    ticker.run(5);
    expect(Math.abs(angle())).toBeGreaterThan(0.1);
    invalidateShadows.mockClear();

    reducedMotion.value = true;
    expect(ticker.ambient.size).toBe(0);
    expect(chair.quaternion.equals(rest)).toBe(true);
    expect(invalidateShadows).toHaveBeenCalledTimes(1);

    reducedMotion.value = false;
    expect(ticker.ambient.size).toBe(1);
    ticker.step(1 / 60);
    expect(Math.abs(angle())).toBeLessThan(0.001);
  });

  it('holds a pose while frozen, without keeping the room rendering', () => {
    const { ticker, angle, ambient } = make();
    ambient.freeze(SWIVEL.period / 4);
    expect(angle()).toBeCloseTo(0.5, 6);
    expect(ticker.ambient.size).toBe(0);
    ambient.freeze(null);
    expect(ticker.ambient.size).toBe(1);
    ticker.step(1 / 60);
    expect(angle()).toBeCloseTo(0.5, 3);
  });
});

describe('focusScreen and toggleMusic', () => {
  it('the screen reports a click through the callback in force at that moment', () => {
    const { ctx, callbacks } = setup();
    const screen = focusScreen(
      {
        node: node('Screen'),
        behavior: 'focusScreen',
        params: { width: 0.55, height: 0.34 },
        label: 'Computer',
      },
      ctx,
    );
    expect(screen.pointer).toBe('interactive');
    screen.onClick?.({ pointerType: 'mouse' });
    expect(callbacks.onScreenActivate).toHaveBeenCalledTimes(1);
    const later = vi.fn();
    callbacks.onScreenActivate = later;
    screen.onClick?.({ pointerType: 'touch' });
    expect(later).toHaveBeenCalledTimes(1);
  });

  it('the radio is plain furniture until music is enabled', () => {
    const off = setup({ music: false });
    const radio = toggleMusic(
      { node: node('Radio'), behavior: 'toggleMusic', params: {}, label: 'Radio' },
      off.ctx,
    );
    expect(radio.pointer).toBe('solid');
    radio.onClick?.({ pointerType: 'mouse' });
    expect(off.callbacks.onMusicToggle).not.toHaveBeenCalled();

    const on = setup({ music: true });
    const live = toggleMusic(
      { node: node('Radio'), behavior: 'toggleMusic', params: {}, label: 'Radio' },
      on.ctx,
    );
    expect(live.pointer).toBe('interactive');
    live.onClick?.({ pointerType: 'mouse' });
    expect(on.callbacks.onMusicToggle).toHaveBeenCalledTimes(1);
  });
});

describe('createBehaviors', () => {
  it('builds one behavior per valid node it has code for', () => {
    const { ctx } = setup();
    const root = new Group();
    const add = (name: string, extras: Record<string, unknown>): Object3D => {
      const child = node(name);
      child.userData = extras;
      root.add(child);
      return child;
    };
    const mug = add('Mug', { behavior: 'hoverScale', scale: 1.1, label: 'Mug' });
    add('KeyC', { behavior: 'pressKey', code: 'KeyC', travel: 0.0035 });
    add('Curtain', { behavior: 'cloth', columns: 24, rows: 24 });
    add('Broken', { behavior: 'swivel', maxAngle: 'wide' });
    add('Desk', {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A registry without `cloth`: a node whose behavior has no code gets none.
    const { cloth: _cloth, ...withoutCloth } = BEHAVIORS;
    const behaviors = createBehaviors(root, ctx, withoutCloth);
    warn.mockRestore();
    expect(behaviors.map((b) => b.node.name)).toEqual(['Mug', 'KeyC']);
    expect(behaviors[0]?.node).toBe(mug);
    expect(behaviors[0]?.label).toBe('Mug');
  });

  it('registers every behavior of the contract', () => {
    expect(Object.keys(BEHAVIORS).sort()).toEqual([...ROOM_BEHAVIORS].sort());
  });
});

describe('Ticker ambient frames', () => {
  const make = (ambientFps: number) => {
    let queue: FrameRequestCallback[] = [];
    let now = 0;
    const render = vi.fn();
    const onFrameTime = vi.fn();
    const ticker = new Ticker({
      render,
      onFrameTime,
      ambientFps,
      document: null,
      requestAnimationFrame: (cb) => queue.push(cb),
      cancelAnimationFrame: () => {},
    });
    /** Runs `frames` display frames of a 60 Hz screen. */
    const display = (frames: number): void => {
      for (let i = 0; i < frames; i++) {
        const pending = queue;
        queue = [];
        now += 1000 / 60;
        for (const cb of pending) cb(now);
      }
    };
    return { ticker, render, onFrameTime, display, pending: () => queue.length };
  };

  it('keeps rendering while ambient work is registered, and stops after', () => {
    const { ticker, render, display, pending } = make(0);
    const stop = ticker.addAmbient(() => {});
    display(30);
    expect(render).toHaveBeenCalledTimes(30);
    expect(ticker.hasAmbient).toBe(true);
    stop();
    display(3);
    expect(render).toHaveBeenCalledTimes(31);
    expect(pending()).toBe(0);
  });

  it('caps ambient-only frames on the low tier, but never requested ones', () => {
    const { ticker, render, display } = make(30);
    const deltas: number[] = [];
    ticker.addAmbient((delta) => deltas.push(delta));
    display(61);
    // 30 fps on a 60 Hz screen: every other display frame.
    expect(render.mock.calls.length).toBeGreaterThanOrEqual(30);
    expect(render.mock.calls.length).toBeLessThanOrEqual(32);
    expect(deltas.at(-1)).toBeCloseTo(1 / 30, 3);

    // A hover animation (a regular updater) gets every display frame.
    render.mockClear();
    let frames = 0;
    ticker.add(() => {
      frames += 1;
      return frames < 20;
    });
    display(20);
    expect(render).toHaveBeenCalledTimes(20);
  });

  it('does not feed capped frames to the adaptive resolution', () => {
    const { ticker, onFrameTime, display } = make(30);
    ticker.addAmbient(() => {});
    display(60);
    expect(onFrameTime).not.toHaveBeenCalled();
  });
});
