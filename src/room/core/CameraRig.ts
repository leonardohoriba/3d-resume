/**
 * The camera and its orbit. The visitor can turn a little around the room's suggested pose and
 * zoom a little; panning is off. The limits keep every edge of the view inside the room, so the
 * cut-away walls and the panorama behind the window never show beside it.
 *
 * `mode` is the rig's explicit state:
 *
 *   orbit ──flyToScreen──▶ flyingIn ──▶ atScreen ──flyToOrbit──▶ flyingOut ──▶ orbit
 *
 * A flight into the screen saves the orbit pose, turns the controls off and moves the camera
 * (position, look-at point, up vector and lens shift together) until it looks straight at the
 * display from the distance where the display covers the viewport. The flight back lands exactly
 * on the saved pose and hands the camera back to the controls. Either flight may start while the
 * other runs: it turns around from wherever the camera is.
 */

import { PerspectiveCamera, type Quaternion, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CameraPose } from '../contract';
import {
  type FrameShift,
  fitDistance,
  frameShift,
  type OrbitPose,
  offsetFromPose,
  poseFromOffset,
  wideDistanceScale,
} from '../util/cameraFit';
import { power3InOut } from '../util/easing';
import {
  coverDistance,
  type FlightTiming,
  flightDuration,
  type ScreenSize,
  visibleFraction,
} from '../util/screenFraming';

export type CameraMode = 'orbit' | 'flyingIn' | 'atScreen' | 'flyingOut';

export interface OrbitLimits {
  /** Radians from +Y (straight down is π). */
  polar: readonly [number, number];
  /** Radians from +Z toward +X. */
  azimuth: readonly [number, number];
  /** Meters from the target, for a landscape viewport (portrait scales them up). */
  distance: readonly [number, number];
}

/**
 * The display the camera flies into, in world space. It lies in its local XY plane, faces local
 * +Z and has local +Y up (the `focusScreen` node, docs/room-contract.md).
 */
export interface ScreenTarget extends ScreenSize {
  center: Vector3;
  quaternion: Quaternion;
}

export interface FlightOptions {
  /** Seconds. Zero (or less) jumps to the end at once. Defaults to `flightDuration()`. */
  duration?: number;
}

export interface CameraRigOptions {
  /** The clock flights run on, in milliseconds. Defaults to `performance.now`. */
  now?: () => number;
}

/**
 * The flights between the orbit and the screen, eased with `power3InOut`: 1.2 s from any landscape
 * orbit (up to the farthest, 5 m from the target), and longer in proportion from the farther
 * portrait orbits, up to 1.6 s (`flightDuration` in util/screenFraming.ts).
 */
export const FLIGHT: FlightTiming = { duration: 1.2, referenceDistance: 5.0, maxDuration: 1.6 };

/**
 * Tuned around room.meta.json's pose (distance 4.06, polar 1.32, azimuth 0.60) by rendering
 * every corner of this box with the outside painted magenta (`e2e/review.spec.ts`): the view
 * stays inside the room up to 16:9. 5.2 m was the last clean distance at the lowest polar angle;
 * 5.0 keeps a margin. Wider screens lower the maximum (see `WIDE_ASPECT`).
 */
export const ORBIT_LIMITS: OrbitLimits = {
  polar: [1.15, 1.42],
  azimuth: [0.35, 0.95],
  distance: [3.2, 5.0],
};

/** Beyond this aspect the largest distance shrinks with the width (21:9 stays clean). */
export const WIDE_ASPECT = 16 / 9;

/**
 * What a portrait viewport keeps in frame: the desk and most of the hutch. The camera backs off
 * until `width` meters fit across the target, up to `maxScale` times the landscape distance.
 *
 * Tuned with `FRAME_SHIFT.portrait` by measuring every corner and edge of the orbit limits with the
 * outside painted magenta, from 260×640 to 412×915 and on portrait tablets (`e2e/review.spec.ts`
 * checks 390×844 and 412×915). Backing off further shows the open space above the walls when the
 * camera is low; a larger shift trades it for the floor's front edge at the bottom. 2.1 m and a
 * scale of 2 leaked up to 5.6% of a 412×915 view.
 */
export const PORTRAIT_FIT = { width: 1.8, maxScale: 1.6 } as const;

/**
 * Lens shift that moves the room clear of the hero: right in landscape, up in portrait. In portrait
 * 0.14 balances the leaks above the walls and below the floor (see `PORTRAIT_FIT`).
 */
export const FRAME_SHIFT = { landscape: 0.07, portrait: 0.14 } as const;

const clamp = (value: number, [min, max]: readonly [number, number]): number =>
  Math.min(Math.max(value, min), max);

const WORLD_UP = new Vector3(0, 1, 0);

/** A camera view the flights move between. */
interface View {
  position: Vector3;
  /** The point the camera looks at. */
  target: Vector3;
  up: Vector3;
  /** Lens shift (see `setAspect`). */
  shift: FrameShift;
}

interface Flight {
  readonly from: View;
  /** Read on every frame, so a resize during the flight still lands on the right framing. */
  readonly to: () => View;
  /** Milliseconds. */
  readonly duration: number;
  /** Clock time of the first frame, or null before it. */
  start: number | null;
  readonly resolve: () => void;
  readonly promise: Promise<void>;
}

function lerpView(a: View, b: View, t: number): View {
  return {
    position: a.position.clone().lerp(b.position, t),
    target: a.target.clone().lerp(b.target, t),
    up: a.up.clone().lerp(b.up, t).normalize(),
    shift: {
      x: a.shift.x + (b.shift.x - a.shift.x) * t,
      y: a.shift.y + (b.shift.y - a.shift.y) * t,
    },
  };
}

export class CameraRig {
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;

  private modeValue: CameraMode = 'orbit';
  private readonly limits: OrbitLimits;
  /** The default pose, inside the limits. */
  private readonly home: OrbitPose;
  /** Portrait framing multiplies every distance by this (1 in landscape). */
  private distanceScale = 1;
  /** Ultrawide screens multiply the largest distance by this (1 up to 16:9). */
  private wideScale = 1;
  private unlocked = false;
  private aspectValue = 1;
  private shift: FrameShift = { x: 0, y: 0 };
  /** Where the camera looks while the controls are off. */
  private readonly look = new Vector3();
  private screen: ScreenTarget | null = null;
  /** The orbit to return to, saved when the camera left it. */
  private saved: { position: Vector3; target: Vector3 } | null = null;
  private flight: Flight | null = null;
  private readonly now: () => number;

  constructor(
    element: HTMLElement,
    pose: CameraPose,
    limits: OrbitLimits = ORBIT_LIMITS,
    options: CameraRigOptions = {},
  ) {
    this.limits = limits;
    this.now = options.now ?? (() => performance.now());
    this.camera = new PerspectiveCamera(pose.fov, 1, 0.05, 40);

    const target = new Vector3(...pose.target);
    const offset = new Vector3(...pose.position).sub(target);
    const raw = poseFromOffset(offset.x, offset.y, offset.z);
    this.home = {
      distance: clamp(raw.distance, limits.distance),
      polar: clamp(raw.polar, limits.polar),
      azimuth: clamp(raw.azimuth, limits.azimuth),
    };

    const controls = new OrbitControls(this.camera, element);
    controls.target.copy(target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.6;
    this.controls = controls;
    this.look.copy(target);

    this.applyLimits();
    this.setPose(this.home);
  }

  get mode(): CameraMode {
    return this.modeValue;
  }

  /** The viewport aspect from the last `setAspect`. */
  get aspect(): number {
    return this.aspectValue;
  }

  /** The default pose, before portrait scaling. */
  get homePose(): OrbitPose {
    return { ...this.home };
  }

  /** The current orbit pose. */
  getPose(): OrbitPose {
    const offset = this.camera.position.clone().sub(this.controls.target);
    return poseFromOffset(offset.x, offset.y, offset.z);
  }

  /** The limits in force, scaled for the viewport (portrait and ultrawide). */
  getLimits(): OrbitLimits {
    const [near, far] = this.limits.distance;
    // A portrait view already backs off to fit the desk; zooming out further would show the
    // open space above and beside the room, so the fitted default is its largest distance.
    const portraitCap =
      this.distanceScale > 1 ? this.home.distance * this.distanceScale : Number.POSITIVE_INFINITY;
    const max = Math.min(far * this.distanceScale * this.wideScale, portraitCap);
    return {
      polar: this.limits.polar,
      azimuth: this.limits.azimuth,
      distance: [Math.min(near * this.distanceScale, max), max],
    };
  }

  /** Moves the camera at once, without damping. Missing fields keep their current value. */
  setPose(pose: Partial<OrbitPose>): void {
    const next = { ...this.getPose(), ...pose };
    const [x, y, z] = offsetFromPose(next);
    this.camera.position.set(x, y, z).add(this.controls.target);
    const damping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = damping;
  }

  /** The default pose, scaled and clamped for the viewport. */
  defaultPose(): OrbitPose {
    const [near, far] = this.getLimits().distance;
    const distance = Math.min(Math.max(this.home.distance * this.distanceScale, near), far);
    return { ...this.home, distance };
  }

  /** Back to the default pose. */
  reset(): void {
    this.setPose(this.defaultPose());
  }

  /** Called on every resize. Portrait viewports back the camera off so the desk still fits. */
  setAspect(aspect: number): void {
    this.aspectValue = aspect;
    const fitted = fitDistance({
      baseDistance: this.home.distance,
      fov: this.camera.fov,
      aspect,
      width: PORTRAIT_FIT.width,
      maxScale: PORTRAIT_FIT.maxScale,
    });
    const scale = fitted / this.home.distance;
    const wide = wideDistanceScale(aspect, WIDE_ASPECT);
    const ratio = scale / this.distanceScale;
    const changed = scale !== this.distanceScale || wide !== this.wideScale;
    this.distanceScale = scale;
    this.wideScale = wide;

    if (this.modeValue !== 'orbit') {
      // A flight owns the camera. Scale the saved orbit the way the orbit itself would scale (the
      // limits clamp it on landing), and keep the display covering the reshaped viewport.
      const saved = this.saved;
      if (saved && ratio !== 1) {
        saved.position.sub(saved.target).multiplyScalar(ratio).add(saved.target);
      }
      const atScreen = this.modeValue === 'atScreen' && !this.flight ? this.screenView() : null;
      if (atScreen) this.applyView(atScreen);
      else this.applyShift(this.screen ? this.shift : this.orbitShift());
      return;
    }

    this.applyShift(this.orbitShift());
    if (!changed) return;
    const distance = this.getPose().distance * ratio;
    this.applyLimits();
    // OrbitControls clamps the distance into the new limits.
    this.setPose({ distance });
  }

  /** The `#debug` panel's "unlock limits" toggle. */
  setLimitsUnlocked(unlocked: boolean): void {
    this.unlocked = unlocked;
    this.applyLimits();
    this.controls.update();
  }

  /** The display the flights target. Without one, flights only switch modes. */
  setScreen(screen: ScreenTarget | null): void {
    this.screen = screen
      ? {
          center: screen.center.clone(),
          quaternion: screen.quaternion.clone(),
          width: screen.width,
          height: screen.height,
        }
      : null;
  }

  /**
   * The share of the display's width and height in view at the end of a flight into it, for the
   * current aspect. The screen texture paints its wallpaper for it.
   */
  screenFraction(): { x: number; y: number } {
    const screen = this.screen;
    if (!screen) return { x: 1, y: 1 };
    const input = { ...screen, fov: this.camera.fov, aspect: this.aspectValue };
    return visibleFraction(input, coverDistance(input));
  }

  /** The display's width / height, or null when there is no display to fly into. */
  screenAspect(): number | null {
    return this.screen ? this.screen.width / this.screen.height : null;
  }

  /**
   * Seconds the next flight takes, in or out: it depends on how far the orbit is from the target
   * (`FLIGHT`). Once the camera has left the orbit, that is the saved orbit.
   */
  flightDuration(): number {
    const orbit = this.saved ?? { position: this.camera.position, target: this.controls.target };
    return flightDuration(orbit.position.distanceTo(orbit.target), FLIGHT);
  }

  /** Advances damping, or the flight. Returns true while the camera still moves. */
  update(delta: number): boolean {
    if (this.flight) return this.stepFlight();
    if (this.modeValue !== 'orbit') return false;
    return this.controls.update(delta);
  }

  /**
   * Flies into the screen (`flightDuration()`, power3InOut) and resolves when the display fills
   * the view. It returns the running flight if one is already headed there, and turns around a
   * flight back.
   */
  flyToScreen(options: FlightOptions = {}): Promise<void> {
    switch (this.modeValue) {
      case 'atScreen':
        return Promise.resolve();
      case 'flyingIn':
        return this.flight?.promise ?? Promise.resolve();
      case 'orbit':
        this.saveOrbit();
        break;
      case 'flyingOut':
        // Turning around: the orbit saved on the way in stays the one to return to.
        break;
    }
    if (!this.screen) {
      this.cancelFlight();
      this.modeValue = 'atScreen';
      this.controls.enabled = false;
      return Promise.resolve();
    }
    return this.fly('flyingIn', () => this.screenView() ?? this.currentView(), options);
  }

  /**
   * Flies back to the orbit pose the camera left, and resolves once the controls have it again.
   * It returns the running flight if one is already headed there, and turns around a flight in.
   */
  flyToOrbit(options: FlightOptions = {}): Promise<void> {
    if (this.modeValue === 'orbit') return Promise.resolve();
    if (this.modeValue === 'flyingOut') return this.flight?.promise ?? Promise.resolve();
    if (!this.screen || !this.saved) {
      this.cancelFlight();
      this.landInOrbit();
      this.requestFrame();
      return Promise.resolve();
    }
    return this.fly('flyingOut', () => this.orbitView(), options);
  }

  /** Ends the running flight at once, at its destination. */
  completeFlight(): void {
    if (this.flight) this.finishFlight();
  }

  /**
   * For review shots and tuning: shows the flight into the screen frozen at `progress` (0 to 1),
   * starting from the orbit pose the camera is in. Null returns to that pose.
   */
  previewFlight(progress: number | null): void {
    if (progress === null) {
      if (!this.flight && this.modeValue !== 'orbit') this.landInOrbit();
      return;
    }
    if (this.flight) return;
    if (this.modeValue === 'orbit') this.saveOrbit();
    const to = this.screenView();
    if (!to) return;
    this.modeValue = progress >= 1 ? 'atScreen' : 'flyingIn';
    this.controls.enabled = false;
    this.applyView(lerpView(this.orbitView(), to, power3InOut(progress)));
  }

  dispose(): void {
    this.cancelFlight();
    this.controls.dispose();
  }

  // --- Flights ----------------------------------------------------------------------------------

  /** Where a flight into the screen ends: on its axis, at the distance where it covers the view. */
  private screenView(): View | null {
    const screen = this.screen;
    if (!screen) return null;
    const distance = coverDistance({ ...screen, fov: this.camera.fov, aspect: this.aspectValue });
    const normal = new Vector3(0, 0, 1).applyQuaternion(screen.quaternion);
    return {
      position: screen.center.clone().addScaledVector(normal, distance),
      target: screen.center.clone(),
      up: new Vector3(0, 1, 0).applyQuaternion(screen.quaternion),
      shift: { x: 0, y: 0 },
    };
  }

  /** The saved orbit pose, or where the controls are if nothing was saved. */
  private orbitView(): View {
    const saved = this.saved;
    return {
      position: (saved?.position ?? this.camera.position).clone(),
      target: (saved?.target ?? this.controls.target).clone(),
      up: WORLD_UP.clone(),
      shift: this.orbitShift(),
    };
  }

  private currentView(): View {
    return {
      position: this.camera.position.clone(),
      target: (this.modeValue === 'orbit' ? this.controls.target : this.look).clone(),
      up: this.camera.up.clone(),
      shift: { ...this.shift },
    };
  }

  /** Stops any damping still under way, then remembers the orbit to come back to. */
  private saveOrbit(): void {
    const damping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = damping;
    this.saved = { position: this.camera.position.clone(), target: this.controls.target.clone() };
  }

  private fly(
    mode: 'flyingIn' | 'flyingOut',
    to: () => View,
    { duration = this.flightDuration() }: FlightOptions,
  ): Promise<void> {
    const from = this.currentView();
    this.cancelFlight();
    this.modeValue = mode;
    this.controls.enabled = false;
    let resolve: () => void = () => {};
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    this.flight = { from, to, duration: duration * 1000, start: null, resolve, promise };
    if (duration <= 0) this.finishFlight();
    this.requestFrame();
    return promise;
  }

  private stepFlight(): boolean {
    const flight = this.flight;
    if (!flight) return false;
    // Wall-clock time, not the ticker's capped delta: a slow device skips frames but the flight
    // still takes its duration, and a tab hidden mid-flight lands as soon as it shows again.
    const now = this.now();
    flight.start ??= now;
    const t = (now - flight.start) / flight.duration;
    if (t >= 1) {
      this.finishFlight();
      return false;
    }
    this.applyView(lerpView(flight.from, flight.to(), power3InOut(t)));
    return true;
  }

  private finishFlight(): void {
    const flight = this.flight;
    if (!flight) return;
    this.flight = null;
    if (this.modeValue === 'flyingIn') {
      this.applyView(flight.to());
      this.modeValue = 'atScreen';
    } else {
      this.landInOrbit();
    }
    flight.resolve();
  }

  /** Drops the running flight where it is. Its promise resolves; the new owner moves on. */
  private cancelFlight(): void {
    const flight = this.flight;
    this.flight = null;
    flight?.resolve();
  }

  /** Puts the camera exactly on the saved orbit and gives it back to the controls. */
  private landInOrbit(): void {
    const saved = this.saved;
    this.saved = null;
    this.camera.up.copy(WORLD_UP);
    if (saved) {
      this.controls.target.copy(saved.target);
      this.camera.position.copy(saved.position);
    }
    this.look.copy(this.controls.target);
    this.modeValue = 'orbit';
    this.controls.enabled = true;
    this.applyLimits();
    this.applyShift(this.orbitShift());
    // Lets OrbitControls take over from this position (and clamp it, if the viewport changed).
    this.setPose({});
  }

  private applyView(view: View): void {
    this.camera.position.copy(view.position);
    this.camera.up.copy(view.up);
    this.camera.lookAt(view.target);
    this.look.copy(view.target);
    this.applyShift(view.shift);
  }

  private orbitShift(): FrameShift {
    return frameShift(this.aspectValue, FRAME_SHIFT);
  }

  /**
   * A view offset is a lens shift: the orbit still turns around the target, which simply sits
   * right of the image center. Units are arbitrary; three uses the ratios.
   */
  private applyShift(shift: FrameShift): void {
    this.shift = { ...shift };
    const aspect = this.aspectValue;
    this.camera.setViewOffset(aspect, 1, -shift.x * aspect, shift.y, aspect, 1);
    this.camera.updateProjectionMatrix();
  }

  /** Asks the room for a frame, the same way a controls move does. */
  private requestFrame(): void {
    this.controls.dispatchEvent({ type: 'change' });
  }

  private applyLimits(): void {
    const c = this.controls;
    if (this.unlocked) {
      c.minPolarAngle = 0.05;
      c.maxPolarAngle = Math.PI / 2;
      c.minAzimuthAngle = Number.NEGATIVE_INFINITY;
      c.maxAzimuthAngle = Number.POSITIVE_INFINITY;
      c.minDistance = 0.5;
      c.maxDistance = 20;
      return;
    }
    const limits = this.getLimits();
    [c.minPolarAngle, c.maxPolarAngle] = limits.polar;
    [c.minAzimuthAngle, c.maxAzimuthAngle] = limits.azimuth;
    [c.minDistance, c.maxDistance] = limits.distance;
  }
}
