import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ui } from '../../src/content/ui-strings';
import { createLoader, overallProgress } from '../../src/hud/loader';
import roomMeta from '../../src/room/assets/room.meta.json';
import { readWithProgress } from '../../src/room/core/AssetLoader';
import { CameraRig, ORBIT_LIMITS } from '../../src/room/core/CameraRig';
import { detectQuality, detectTier, qualityProfile } from '../../src/room/core/quality';
import { AdaptiveResolution, PIXEL_RATIO_STEP } from '../../src/room/core/RendererSystem';
import { Ticker } from '../../src/room/core/Ticker';
import {
  fitDistance,
  frameShift,
  offsetFromPose,
  poseFromOffset,
  wideDistanceScale,
} from '../../src/room/util/cameraFit';

describe('quality tiers', () => {
  const desktop = { coarsePointer: false, shortSide: 1080, cores: 8, memory: 8 };

  it('gives a capable desktop the high tier', () => {
    expect(detectTier(desktop)).toBe('high');
  });

  it('gives phones and weak machines the low tier', () => {
    expect(detectTier({ ...desktop, coarsePointer: true, shortSide: 390 })).toBe('low');
    expect(detectTier({ ...desktop, cores: 2 })).toBe('low');
    expect(detectTier({ ...desktop, memory: 2 })).toBe('low');
  });

  it('keeps tablets with a large screen on the high tier', () => {
    expect(detectTier({ ...desktop, coarsePointer: true, shortSide: 820 })).toBe('high');
  });

  it('obeys ?tier= and ignores an unknown value', () => {
    expect(detectTier({ ...desktop, override: 'low' })).toBe('low');
    expect(detectTier({ ...desktop, coarsePointer: true, shortSide: 390, override: 'high' })).toBe(
      'high',
    );
    expect(detectTier({ ...desktop, override: 'ultra' })).toBe('high');
  });

  it('builds profiles: antialiasing and shadows on high, a lower pixel ratio cap on mobile', () => {
    expect(qualityProfile('high', false)).toMatchObject({
      antialias: true,
      shadows: true,
      shadowMapSize: 2048,
      maxPixelRatio: 2,
    });
    expect(qualityProfile('low', true)).toMatchObject({
      antialias: false,
      shadows: false,
      maxPixelRatio: 1.5,
    });
  });

  it('derives mobile from the pointer, independently of the tier', () => {
    const profile = detectQuality({ coarsePointer: true, shortSide: 390, override: 'high' });
    expect(profile.tier).toBe('high');
    expect(profile.mobile).toBe(true);
  });
});

describe('camera fit', () => {
  const base = { baseDistance: 4, fov: 35, width: 2.1, maxScale: 2 };

  it('keeps the base distance on landscape screens', () => {
    expect(fitDistance({ ...base, aspect: 16 / 10 })).toBe(4);
  });

  it('backs off on portrait screens until the width fits, up to maxScale', () => {
    const portrait = fitDistance({ ...base, aspect: 390 / 844 });
    expect(portrait).toBeGreaterThan(4);
    expect(portrait).toBeLessThanOrEqual(8);
    const halfWidth = portrait * Math.tan((35 * Math.PI) / 360) * (390 / 844);
    expect(halfWidth * 2).toBeCloseTo(2.1, 5);
    expect(fitDistance({ ...base, aspect: 0.1 })).toBe(8);
  });

  it('ignores a degenerate viewport', () => {
    expect(fitDistance({ ...base, aspect: 0 })).toBe(4);
    expect(fitDistance({ ...base, aspect: Number.NaN })).toBe(4);
  });

  it('shrinks the largest distance beyond 16:9 only', () => {
    expect(wideDistanceScale(16 / 10, 16 / 9)).toBe(1);
    expect(wideDistanceScale(32 / 9, 16 / 9)).toBeCloseTo(0.5);
  });

  it('shifts the image right in landscape and up in portrait', () => {
    const shift = { landscape: 0.07, portrait: 0.14 };
    expect(frameShift(16 / 9, shift)).toEqual({ x: 0.07, y: 0 });
    expect(frameShift(1, shift)).toEqual({ x: 0, y: 0 });
    expect(frameShift(0.5, shift)).toEqual({ x: 0, y: 0.14 });
    const halfway = frameShift(7 / 6, shift);
    expect(halfway.x).toBeCloseTo(0.035);
  });

  it('converts between offsets and orbit poses', () => {
    const [px, py, pz] = roomMeta.camera.position as [number, number, number];
    const [tx, ty, tz] = roomMeta.camera.target as [number, number, number];
    const pose = poseFromOffset(px - tx, py - ty, pz - tz);
    expect(pose.distance).toBeCloseTo(4.055, 2);
    expect(pose.polar).toBeCloseTo(1.32, 2);
    expect(pose.azimuth).toBeCloseTo(0.6, 2);
    const [x, y, z] = offsetFromPose(pose);
    expect([x, y, z].map((v) => Number(v.toFixed(6)))).toEqual([px - tx, py - ty, pz - tz]);
  });
});

describe('CameraRig', () => {
  const rig = () => new CameraRig(document.createElement('div'), roomMeta.camera as never);

  it('starts at the suggested pose, which sits inside the limits', () => {
    const pose = rig().getPose();
    expect(pose.distance).toBeCloseTo(4.055, 2);
    expect(pose.polar).toBeGreaterThanOrEqual(ORBIT_LIMITS.polar[0]);
    expect(pose.polar).toBeLessThanOrEqual(ORBIT_LIMITS.polar[1]);
    expect(pose.azimuth).toBeGreaterThanOrEqual(ORBIT_LIMITS.azimuth[0]);
    expect(pose.azimuth).toBeLessThanOrEqual(ORBIT_LIMITS.azimuth[1]);
  });

  it('clamps poses to the limits, and unlocking lifts them', () => {
    const r = rig();
    r.setPose({ azimuth: 2, polar: 0.3, distance: 20 });
    const clamped = r.getPose();
    expect(clamped.azimuth).toBeCloseTo(ORBIT_LIMITS.azimuth[1]);
    expect(clamped.polar).toBeCloseTo(ORBIT_LIMITS.polar[0]);
    expect(clamped.distance).toBeCloseTo(ORBIT_LIMITS.distance[1]);

    r.setLimitsUnlocked(true);
    r.setPose({ azimuth: 2 });
    expect(r.getPose().azimuth).toBeCloseTo(2);
  });

  it('backs off in portrait and caps the zoom-out at the fitted default', () => {
    const r = rig();
    r.setAspect(390 / 844);
    const limits = r.getLimits();
    expect(r.getPose().distance).toBeGreaterThan(5);
    expect(limits.distance[1]).toBeCloseTo(r.defaultPose().distance);
    r.setAspect(16 / 10);
    expect(r.getPose().distance).toBeCloseTo(4.055, 2);
  });

  it('keeps ultrawide screens closer', () => {
    const r = rig();
    r.setAspect(21 / 9);
    expect(r.getLimits().distance[1]).toBeLessThan(ORBIT_LIMITS.distance[1]);
    expect(r.getPose().distance).toBeLessThanOrEqual(r.getLimits().distance[1] + 1e-9);
  });

  it('switches modes through the phase 7 flight stubs', async () => {
    const r = rig();
    expect(r.mode).toBe('orbit');
    await r.flyToScreen();
    expect(r.mode).toBe('atScreen');
    expect(r.controls.enabled).toBe(false);
    expect(r.update(0.016)).toBe(false);
    await r.flyToOrbit();
    expect(r.mode).toBe('orbit');
    expect(r.controls.enabled).toBe(true);
  });
});

describe('AdaptiveResolution', () => {
  it('steps the pixel ratio down when frames average over 22 ms', () => {
    const adaptive = new AdaptiveResolution(1, 4);
    expect([30, 30, 30].map((ms) => adaptive.sample(ms, 2))).toEqual([null, null, null]);
    expect(adaptive.sample(30, 2)).toBe(2 - PIXEL_RATIO_STEP);
  });

  it('keeps the pixel ratio at 60 fps and never goes below the floor', () => {
    const adaptive = new AdaptiveResolution(1, 2);
    adaptive.sample(16, 2);
    expect(adaptive.sample(17, 2)).toBeNull();
    adaptive.sample(40, 1);
    expect(adaptive.sample(40, 1)).toBeNull();
    adaptive.sample(40, 1.1);
    expect(adaptive.sample(40, 1.1)).toBe(1);
  });

  it('ignores stalls', () => {
    const adaptive = new AdaptiveResolution(1, 2);
    expect(adaptive.sample(1000, 2)).toBeNull();
    expect(adaptive.sample(16, 2)).toBeNull();
  });
});

describe('Ticker', () => {
  let queue: Array<[number, FrameRequestCallback]>;
  let nextHandle: number;
  let now: number;
  const doc = {
    hidden: false,
    listeners: new Set<() => void>(),
    addEventListener(_: string, fn: () => void) {
      this.listeners.add(fn);
    },
    removeEventListener(_: string, fn: () => void) {
      this.listeners.delete(fn);
    },
  };

  const make = (render = vi.fn(), onFrameTime = vi.fn()) =>
    new Ticker({
      render,
      onFrameTime,
      document: doc as unknown as Document,
      requestAnimationFrame: (cb) => {
        queue.push([++nextHandle, cb]);
        return nextHandle;
      },
      cancelAnimationFrame: (handle) => {
        queue = queue.filter(([h]) => h !== handle);
      },
    });

  /** Runs the pending animation frames, 16 ms apart. */
  const flush = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      const pending = queue;
      queue = [];
      now += 16;
      for (const [, cb] of pending) cb(now);
    }
  };

  beforeEach(() => {
    queue = [];
    nextHandle = 0;
    now = 0;
    doc.hidden = false;
    doc.listeners.clear();
  });

  it('renders only when asked, once per request burst', () => {
    const render = vi.fn();
    const ticker = make(render);
    ticker.requestFrame();
    ticker.requestFrame();
    expect(queue).toHaveLength(1);
    flush();
    expect(render).toHaveBeenCalledTimes(1);
    flush(3);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('keeps rendering while an updater needs frames, and measures consecutive frames', () => {
    const render = vi.fn();
    const onFrameTime = vi.fn();
    const ticker = make(render, onFrameTime);
    let remaining = 3;
    ticker.add(() => {
      remaining -= 1;
      return remaining > 0;
    });
    flush(10);
    expect(render).toHaveBeenCalledTimes(3);
    // The first frame of a run has no previous frame to measure against.
    expect(onFrameTime).toHaveBeenCalledTimes(2);
    expect(onFrameTime).toHaveBeenLastCalledWith(16);
  });

  it('does not render while paused, and draws a fresh frame on resume', () => {
    const render = vi.fn();
    const ticker = make(render);
    ticker.setPaused(true);
    ticker.requestFrame();
    flush(2);
    expect(render).not.toHaveBeenCalled();
    ticker.setPaused(false);
    flush();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('stops while the tab is hidden', () => {
    const render = vi.fn();
    const ticker = make(render);
    ticker.add(() => true);
    flush(2);
    expect(render).toHaveBeenCalledTimes(2);
    doc.hidden = true;
    for (const fn of doc.listeners) fn();
    flush(3);
    expect(render).toHaveBeenCalledTimes(2);
    doc.hidden = false;
    for (const fn of doc.listeners) fn();
    flush();
    expect(render).toHaveBeenCalledTimes(3);
    ticker.dispose();
    expect(doc.listeners.size).toBe(0);
  });

  it('passes the frame delta in seconds to updaters', () => {
    const ticker = make();
    const deltas: number[] = [];
    ticker.add((delta) => {
      deltas.push(delta);
      return deltas.length < 3;
    });
    flush(3);
    expect(deltas).toEqual([0, 0.016, 0.016]);
  });
});

describe('readWithProgress', () => {
  function streamed(chunks: number[], ok = true, status = 200): Response {
    let index = 0;
    return {
      ok,
      status,
      body: {
        getReader: () => ({
          read: async () => {
            const size = chunks[index++];
            return size === undefined
              ? { done: true, value: undefined }
              : { done: false, value: new Uint8Array(size).fill(index) };
          },
        }),
      },
    } as unknown as Response;
  }

  it('reports progress against the expected size and returns every byte', async () => {
    const seen: number[] = [];
    const buffer = await readWithProgress(streamed([40, 40, 20]), 100, (f) => seen.push(f));
    expect(buffer.byteLength).toBe(100);
    expect(seen).toEqual([0.4, 0.8, 0.999, 1]);
    expect(new Uint8Array(buffer)[99]).toBe(3);
  });

  it('copes with a file larger than room.meta.json says', async () => {
    const seen: number[] = [];
    const buffer = await readWithProgress(streamed([60, 60]), 100, (f) => seen.push(f));
    expect(buffer.byteLength).toBe(120);
    expect(Math.max(...seen)).toBe(1);
    expect(seen.every((f, i) => i === 0 || f >= (seen[i - 1] ?? 0))).toBe(true);
  });

  it('fails on an HTTP error', async () => {
    await expect(readWithProgress(streamed([], false, 404), 100, () => {})).rejects.toThrow('404');
  });
});

describe('loader', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div class="loader" id="loader" hidden>
        <div class="loader__track" role="progressbar" aria-valuenow="0"><div class="loader__fill"></div></div>
        <p class="loader__stage" aria-hidden="true"></p>
      </div>
      <p class="room-status" id="room-status" role="status"></p>`;
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('maps stage progress onto one bar', () => {
    expect(overallProgress({ stage: 'engine', value: 0 })).toBe(0);
    expect(overallProgress({ stage: 'assets', value: 0 })).toBeCloseTo(0.3);
    expect(overallProgress({ stage: 'assets', value: 1 })).toBeCloseTo(0.8);
    expect(overallProgress({ stage: 'compile', value: 1 })).toBe(1);
  });

  it('shows the stage, only moves forward and hides when done', () => {
    vi.useFakeTimers();
    const loader = createLoader(document);
    const root = document.getElementById('loader') as HTMLElement;
    const bar = root.querySelector('[role="progressbar"]') as HTMLElement;
    loader.start();
    expect(root.hidden).toBe(false);
    expect(root.querySelector('.loader__stage')?.textContent).toBe(ui.hud.loadingStages.engine);

    loader.progress({ stage: 'assets', value: 0.5 });
    expect(bar.getAttribute('aria-valuenow')).toBe('55');
    loader.progress({ stage: 'assets', value: 0.2 });
    expect(bar.getAttribute('aria-valuenow')).toBe('55');

    loader.done();
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
    expect(document.getElementById('room-status')?.textContent).toBe(ui.hud.loaded);
    vi.runAllTimers();
    expect(root.hidden).toBe(true);
    vi.useRealTimers();
  });

  it('gives way to a visible note when the room cannot run', () => {
    const loader = createLoader(document);
    loader.start();
    loader.fail();
    expect(document.getElementById('loader')?.hidden).toBe(true);
    const status = document.getElementById('room-status');
    expect(status?.textContent).toBe(ui.hud.roomUnavailable);
    expect(status?.classList.contains('is-visible')).toBe(true);
  });
});
