import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import roomMeta from '../../src/room/assets/room.meta.json';
import { CameraRig, FLIGHT, type ScreenTarget } from '../../src/room/core/CameraRig';
import { SCREEN_TEXTURE_MAX_SIDE } from '../../src/room/core/ScreenWallpaper';
import { frameShift } from '../../src/room/util/cameraFit';
import { power3InOut } from '../../src/room/util/easing';
import {
  coverDistance,
  flightDuration,
  SCREEN_OVERSCAN,
  SCREEN_TEXTURE_STEP,
  screenTextureSize,
  visibleFraction,
  wallpaperBand,
} from '../../src/room/util/screenFraming';

/** The `Screen` node of room.glb: on the desk, tilted back 8 degrees, facing the room (+Z). */
const SCREEN: ScreenTarget = {
  center: new Vector3(1.48, 1.0086573, 0.1920535),
  quaternion: new Quaternion(-0.069756476, 0, 0, 0.99756405),
  width: 0.5496,
  height: 0.3381,
};

/** Portrait phone, square, the 1440×900 review size, 16:9 and 21:9. */
const ASPECTS = [390 / 844, 1, 1440 / 900, 16 / 9, 21 / 9];

/** A rig on a fake clock, aimed at the screen. */
function setup(aspect = 1440 / 900) {
  const clock = { now: 0 };
  const rig = new CameraRig(document.createElement('div'), roomMeta.camera as never, undefined, {
    now: () => clock.now,
  });
  rig.setAspect(aspect);
  rig.setScreen(SCREEN);
  /** Runs the rig's frames every 16 ms of fake time, `ms` long. */
  const run = (ms: number) => {
    const end = clock.now + ms;
    while (clock.now < end) {
      rig.update(0.016);
      clock.now += 16;
    }
    rig.update(0.016);
  };
  return { rig, clock, run };
}

/** The screen's corners and center, projected to normalized device coordinates. */
function projectScreen(rig: CameraRig) {
  const { camera } = rig;
  camera.updateMatrixWorld();
  const corner = (x: number, y: number) =>
    new Vector3((x * SCREEN.width) / 2, (y * SCREEN.height) / 2, 0)
      .applyQuaternion(SCREEN.quaternion)
      .add(SCREEN.center)
      .project(camera);
  const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  return {
    center: SCREEN.center.clone().project(camera),
    minX: Math.min(...corners.map((c) => c.x)),
    maxX: Math.max(...corners.map((c) => c.x)),
    minY: Math.min(...corners.map((c) => c.y)),
    maxY: Math.max(...corners.map((c) => c.y)),
  };
}

const snapshot = (rig: CameraRig) => ({
  position: rig.camera.position.clone(),
  target: rig.controls.target.clone(),
  quaternion: rig.camera.quaternion.clone(),
  projection: rig.camera.projectionMatrix.clone(),
  pose: rig.getPose(),
});

function expectSameView(a: ReturnType<typeof snapshot>, b: ReturnType<typeof snapshot>) {
  expect(b.position.distanceTo(a.position)).toBeLessThan(1e-9);
  expect(b.target.distanceTo(a.target)).toBeLessThan(1e-12);
  expect(b.quaternion.angleTo(a.quaternion)).toBeLessThan(1e-7);
  b.projection.elements.forEach((value, i) => {
    expect(value).toBeCloseTo(a.projection.elements[i] ?? Number.NaN, 12);
  });
}

describe('power3InOut', () => {
  it('starts and ends at rest, and is symmetric', () => {
    expect(power3InOut(0)).toBe(0);
    expect(power3InOut(1)).toBe(1);
    expect(power3InOut(0.5)).toBeCloseTo(0.5);
    for (const t of [0.1, 0.25, 0.4]) {
      expect(power3InOut(t) + power3InOut(1 - t)).toBeCloseTo(1, 12);
    }
    expect(power3InOut(-1)).toBe(0);
    expect(power3InOut(2)).toBe(1);
  });
});

describe('screen framing', () => {
  it.each(ASPECTS)(
    'the cover distance fills a %f viewport and overflows by the overscan',
    (aspect) => {
      const input = { width: SCREEN.width, height: SCREEN.height, fov: 35, aspect };
      const seen = visibleFraction(input, coverDistance(input));
      expect(seen.x).toBeLessThanOrEqual(1 / SCREEN_OVERSCAN + 1e-12);
      expect(seen.y).toBeLessThanOrEqual(1 / SCREEN_OVERSCAN + 1e-12);
      expect(Math.max(seen.x, seen.y)).toBeCloseTo(1 / SCREEN_OVERSCAN, 12);
    },
  );

  it.each(ASPECTS)(
    'the texture band shows each pixel of a %f viewport where the desktop paints it',
    (aspect) => {
      // A viewport pixel and the wallpaper point the desktop paints there (wallpaper.ts lays the
      // picture out in height units around the horizontal center).
      const viewport = { width: 1000 * aspect, height: 1000 };
      const input = { width: SCREEN.width, height: SCREEN.height, fov: 35, aspect };
      const seen = visibleFraction(input, coverDistance(input));
      const texture = { height: 900, width: (900 * SCREEN.width) / SCREEN.height };
      const band = wallpaperBand(texture.height, seen.y);
      for (const [px, py] of [
        [0, 0],
        [viewport.width, viewport.height],
        [viewport.width * 0.3, viewport.height * 0.8],
      ] as const) {
        const desktop = {
          x: (px - viewport.width / 2) / viewport.height,
          y: py / viewport.height,
        };
        // The pixel's point on the display (u, v in 0..1), looking straight at its center.
        const u = 0.5 + (px / viewport.width - 0.5) * seen.x;
        const v = 0.5 + (py / viewport.height - 0.5) * seen.y;
        // What the texture paints there: wallpaper laid out in the band, `band.height` per unit.
        const onScreen = {
          x: (u * texture.width - texture.width / 2) / band.height,
          y: (v * texture.height - band.top) / band.height,
        };
        expect(onScreen.x).toBeCloseTo(desktop.x, 9);
        expect(onScreen.y).toBeCloseTo(desktop.y, 9);
      }
    },
  );
});

describe('flight duration', () => {
  it('flies every landscape orbit in 1.2 s', () => {
    for (const distance of [3.2, 4.06, 5]) expect(flightDuration(distance, FLIGHT)).toBe(1.2);
  });

  it('takes longer in proportion from farther away, up to the cap', () => {
    expect(flightDuration(6, FLIGHT)).toBeCloseTo(1.44, 12);
    expect(flightDuration(6.6, FLIGHT)).toBeCloseTo(1.584, 12);
    expect(flightDuration(20, FLIGHT)).toBe(FLIGHT.maxDuration);
    expect(flightDuration(Number.NaN, FLIGHT)).toBe(FLIGHT.duration);
  });

  it('a portrait phone flies longer than a landscape screen, within the cap', () => {
    const landscape = setup(1440 / 900).rig;
    const portrait = setup(390 / 844).rig;
    expect(landscape.flightDuration()).toBe(FLIGHT.duration);
    expect(portrait.flightDuration()).toBeGreaterThan(1.4);
    expect(portrait.flightDuration()).toBeLessThanOrEqual(FLIGHT.maxDuration);
  });

  it('the flight back takes as long as the flight in, from the saved orbit', async () => {
    const { rig, run } = setup(390 / 844);
    const duration = rig.flightDuration();
    const flight = rig.flyToScreen();
    // Up close, the next flight is still timed from the orbit it returns to.
    expect(rig.flightDuration()).toBe(duration);
    run(1200 + 32);
    expect(rig.mode).toBe('flyingIn');
    run(duration * 1000 - 1200);
    await flight;
    expect(rig.mode).toBe('atScreen');
    expect(rig.flightDuration()).toBe(duration);
  });
});

describe('screen texture size', () => {
  const aspect = SCREEN.width / SCREEN.height;
  const sizeFor = (width: number, height: number, pixelRatio: number, maxSide: number) => {
    const input = { width: SCREEN.width, height: SCREEN.height, fov: 35, aspect: width / height };
    return screenTextureSize({
      width,
      height,
      pixelRatio,
      visible: visibleFraction(input, coverDistance(input)),
      aspect,
      maxSide,
    });
  };

  it('gives every device pixel of the cut at least one texel, keeping the display aspect', () => {
    for (const [width, height, ratio] of [
      [1440, 900, 1],
      [1440, 900, 2],
      [1280, 800, 1.25],
      [390, 844, 1],
      [768, 1024, 1],
    ] as const) {
      const input = { width: SCREEN.width, height: SCREEN.height, fov: 35, aspect: width / height };
      const seen = visibleFraction(input, coverDistance(input));
      const texture = sizeFor(width, height, ratio, 4096);
      expect(texture.width * seen.x, `${width}×${height}@${ratio} across`).toBeGreaterThanOrEqual(
        width * ratio - 1,
      );
      expect(texture.height * seen.y, `${width}×${height}@${ratio} down`).toBeGreaterThanOrEqual(
        height * ratio - 1,
      );
      expect(texture.height % SCREEN_TEXTURE_STEP).toBe(0);
      expect(texture.width / texture.height).toBeCloseTo(aspect, 2);
    }
  });

  it('caps the longer side per tier', () => {
    // A phone: 390×844 at the low tier's 1.5 shows a narrow band of the display, up close.
    expect(sizeFor(390, 844, 1.5, SCREEN_TEXTURE_MAX_SIDE.low)).toEqual({
      width: 2048,
      height: 1260,
    });
    const wide = sizeFor(2560, 1440, 2, SCREEN_TEXTURE_MAX_SIDE.high);
    expect(wide.width).toBe(SCREEN_TEXTURE_MAX_SIDE.high);
    expect(wide.width / wide.height).toBeCloseTo(aspect, 2);
  });

  it('a few pixels of resize keep the same size, so nothing repaints', () => {
    // A phone's address bar sliding away changes the height a little.
    expect(sizeFor(1440, 900, 1, 4096)).toEqual(sizeFor(1440, 905, 1, 4096));
    expect(sizeFor(1440, 900, 1, 4096)).toEqual(sizeFor(1442, 900, 1, 4096));
  });
});

describe('camera flights', () => {
  it.each(ASPECTS)('ends a flight with the screen covering a %f viewport, centered', (aspect) => {
    const { rig } = setup(aspect);
    void rig.flyToScreen({ duration: 0 });
    expect(rig.mode).toBe('atScreen');
    const seen = projectScreen(rig);
    expect(seen.center.x).toBeCloseTo(0, 9);
    expect(seen.center.y).toBeCloseTo(0, 9);
    expect(seen.minX).toBeLessThanOrEqual(-1);
    expect(seen.maxX).toBeGreaterThanOrEqual(1);
    expect(seen.minY).toBeLessThanOrEqual(-1);
    expect(seen.maxY).toBeGreaterThanOrEqual(1);
    // Tight: the display overflows the viewport by the overscan, no more.
    const overflow = Math.min(seen.maxX, seen.maxY);
    expect(overflow).toBeCloseTo(SCREEN_OVERSCAN, 6);
    // The camera looks straight at it, upright with it.
    const facing = new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
    const normal = new Vector3(0, 0, 1).applyQuaternion(SCREEN.quaternion);
    expect(facing.dot(normal)).toBeCloseTo(-1, 9);
  });

  it.each(ASPECTS)('restores the orbit exactly after a round trip (%f)', async (aspect) => {
    const { rig } = setup(aspect);
    rig.setPose({ azimuth: 0.8, polar: 1.3, distance: 4.4 });
    const before = snapshot(rig);
    await rig.flyToScreen({ duration: 0 });
    expect(rig.controls.enabled).toBe(false);
    await rig.flyToOrbit({ duration: 0 });
    expect(rig.mode).toBe('orbit');
    expect(rig.controls.enabled).toBe(true);
    expectSameView(before, snapshot(rig));
    expect(rig.camera.up.toArray()).toEqual([0, 1, 0]);
  });

  it('flies over 1.2 s of wall-clock time and lands on the same pose', async () => {
    const { rig, run } = setup();
    const before = snapshot(rig);
    let arrived = false;
    const flight = rig.flyToScreen().then(() => {
      arrived = true;
    });
    expect(rig.mode).toBe('flyingIn');
    expect(rig.update(0.016)).toBe(true);
    run(FLIGHT.duration * 500);
    expect(rig.mode).toBe('flyingIn');
    // Halfway in time is halfway along the eased path.
    const halfway = rig.camera.position.distanceTo(before.position);
    expect(halfway).toBeGreaterThan(0.3);
    run(FLIGHT.duration * 500 + 32);
    await flight;
    expect(arrived).toBe(true);
    expect(rig.mode).toBe('atScreen');
    expect(rig.update(0.016)).toBe(false);

    const back = rig.flyToOrbit();
    expect(rig.mode).toBe('flyingOut');
    run(FLIGHT.duration * 1000 + 32);
    await back;
    expect(rig.mode).toBe('orbit');
    expectSameView(before, snapshot(rig));
  });

  it('turns around mid-flight and still lands exactly on the saved orbit', async () => {
    const { rig, run } = setup();
    const before = snapshot(rig);
    const flightIn = rig.flyToScreen();
    // Asking again returns the flight under way.
    expect(rig.flyToScreen()).toBe(flightIn);
    run(400);
    const flightOut = rig.flyToOrbit();
    // The flight in resolves: it was superseded.
    await flightIn;
    expect(rig.mode).toBe('flyingOut');
    run(200);
    const again = rig.flyToScreen();
    await flightOut;
    run(FLIGHT.duration * 1000 + 32);
    await again;
    expect(rig.mode).toBe('atScreen');
    await rig.flyToOrbit({ duration: 0 });
    expectSameView(before, snapshot(rig));
  });

  it('keeps covering the screen through a resize, and lands in the new orbit framing', async () => {
    const { rig } = setup(1440 / 900);
    await rig.flyToScreen({ duration: 0 });
    rig.setAspect(21 / 9);
    const seen = projectScreen(rig);
    expect(seen.minX).toBeLessThanOrEqual(-1);
    expect(seen.maxY).toBeGreaterThanOrEqual(1);
    expect(seen.center.x).toBeCloseTo(0, 9);

    await rig.flyToOrbit({ duration: 0 });
    const reference = setup(21 / 9).rig;
    expect(rig.getPose().distance).toBeCloseTo(reference.getPose().distance, 9);
    expect(rig.getPose().distance).toBeLessThanOrEqual(rig.getLimits().distance[1] + 1e-9);
    // The lens shift is back, for the new aspect.
    const shift = frameShift(21 / 9, { landscape: 0.07, portrait: 0.14 });
    expect(rig.camera.view?.offsetX).toBeCloseTo((-shift.x * 21) / 9, 12);
  });

  it('can be frozen mid-flight for review shots, and released back to the orbit', () => {
    const { rig } = setup();
    const before = snapshot(rig);
    rig.previewFlight(0.5);
    expect(rig.mode).toBe('flyingIn');
    expect(rig.update(0.016)).toBe(false);
    rig.previewFlight(1);
    expect(rig.mode).toBe('atScreen');
    expect(projectScreen(rig).center.x).toBeCloseTo(0, 9);
    rig.previewFlight(null);
    expect(rig.mode).toBe('orbit');
    expectSameView(before, snapshot(rig));
  });

  it('pausing lands a running flight', async () => {
    const { rig, run } = setup();
    const flight = rig.flyToScreen();
    run(100);
    rig.completeFlight();
    await flight;
    expect(rig.mode).toBe('atScreen');
  });
});
