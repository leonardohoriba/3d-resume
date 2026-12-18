/**
 * The 3D room. The entry imports this module on demand, so three.js stays out of the entry chunk.
 *
 *   const room = createRoom(canvas, { quality, onProgress });
 *   await room.ready;            // loaded, compiled and drawn once
 *   room.setPaused(true);        // the desktop is open: stop rendering
 */

import { type Object3D, Quaternion, Vector3 } from 'three';
import { features as appFeatures, type Features } from '../app/features';
import { settings as appSettings, type ResolvedTheme } from '../app/settings';
import { phase as appPhase } from '../app/state';
import roomUrl from './assets/room.glb?url';
import roomMetaJson from './assets/room.meta.json';
import { createBehaviors } from './behaviors';
import {
  createRoomContext,
  disposeRoomContext,
  type RoomCallbacks,
  type RoomContext,
} from './context';
import type { RoomMeta } from './contract';
import type { BooleanSource } from './core/AmbientMotion';
import { compileScene, loadRoomGltf, type ProgressCallback } from './core/AssetLoader';
import { findBackdropPhoto, loadImageTexture, prefersSaveData } from './core/backdropPhoto';
import type { QualityProfile } from './core/quality';
import { type PixelSize, SCREEN_TEXTURE_MAX_SIDE, ScreenWallpaper } from './core/ScreenWallpaper';
import { InteractionManager, type PhaseSource } from './interaction/InteractionManager';
import { createLighting, readLightingKind } from './lighting';
import { screenTextureSize } from './util/screenFraming';

export type { SoundName } from './audio/AudioManager';
export type { LoadProgress, LoadStage } from './core/AssetLoader';
export type { CameraMode } from './core/CameraRig';
export type { QualityProfile, QualityTier } from './core/quality';

const roomMeta = roomMetaJson as RoomMeta;

export interface RoomOptions extends RoomCallbacks {
  quality: QualityProfile;
  /** Loading progress, stage by stage (`engine`, `assets`, `compile`). */
  onProgress?: ProgressCallback;
  /**
   * The WebGL context was lost after the room was ready. The room stops; the page should show
   * its fallback. A loss while loading rejects `ready` instead.
   */
  onContextLost?: () => void;
  /**
   * A fetch of room.glb the entry started before this chunk loaded, so the two downloads overlap.
   * Without it the room fetches the file itself.
   */
  glb?: Promise<Response>;
  /** The app phase: the room takes pointer and keyboard input only in `room`. Defaults to the app's. */
  phase?: PhaseSource;
  /**
   * Mute, reduced motion and the theme (the screen shows the desktop's wallpaper in it). Defaults
   * to the app's settings.
   */
  settings?: {
    muted: { readonly value: boolean };
    reducedMotion: BooleanSource;
    resolvedTheme?: ThemeSource;
  };
  /** Feature flags (the radio needs `music`). Defaults to the app's. */
  features?: Features;
}

/** The theme, as a signal (`settings.resolvedTheme` fits). */
export interface ThemeSource {
  readonly value: ResolvedTheme;
  /** Calls back at once with the current theme, then on every change. */
  subscribe(listener: (theme: ResolvedTheme) => void): () => void;
}

export interface RoomHandle {
  /** Resolves once the room is loaded, compiled and drawn. Rejects if it cannot load. */
  readonly ready: Promise<void>;
  /**
   * Flies the camera into the computer's screen (1.2 s from a landscape orbit, up to 1.6 s from the
   * farther portrait one, with a whoosh) and resolves when the display fills the view. Under reduced motion, or before the room has loaded, the camera stays
   * where it is and this resolves at once.
   */
  flyToScreen(): Promise<void>;
  /** Flies back to the orbit pose the camera left (at once under reduced motion). */
  flyToOrbit(): Promise<void>;
  /**
   * Stops (true) or resumes (false) rendering, e.g. while the desktop covers the room. Pausing
   * lands a running flight; resuming draws a frame at once, so the canvas is ready to be seen.
   */
  setPaused(paused: boolean): void;
  dispose(): void;
}

export function createRoom(canvas: HTMLCanvasElement, options: RoomOptions): RoomHandle {
  // This code runs, so the room chunk (three.js included) has loaded.
  options.onProgress?.({ stage: 'engine', value: 1 });

  let disposed = false;
  let loaded = false;
  let rejectLoad: ((reason: Error) => void) | null = null;
  const contextLost = new Promise<never>((_, reject) => {
    rejectLoad = reject;
  });

  const settings = options.settings ?? appSettings;
  const theme: ThemeSource = settings.resolvedTheme ?? appSettings.resolvedTheme;
  const ctx = createRoomContext(canvas, {
    quality: options.quality,
    meta: roomMeta,
    callbacks: {
      onScreenActivate: options.onScreenActivate,
      onScreenHover: options.onScreenHover,
      onMusicToggle: options.onMusicToggle,
    },
    muted: settings.muted,
    reducedMotion: settings.reducedMotion,
    onContextLost: () => {
      ctx.ticker.setPaused(true);
      if (loaded) options.onContextLost?.();
      else rejectLoad?.(new Error('The WebGL context was lost while the room was loading.'));
    },
  });

  // The screen's wallpaper follows the theme, and its layout and size follow the viewport (see
  // ScreenWallpaper). A resize only matters up close, so it is applied before each flight in and
  // before the room shows again.
  let wallpaper: ScreenWallpaper | null = null;
  let stopTheme: (() => void) | null = null;
  const syncScreen = (): void => {
    const fraction = ctx.rig.screenFraction();
    if (wallpaper?.paint(theme.value, fraction.y, screenPixels(ctx))) ctx.ticker.requestFrame();
  };
  const onScreen = (screen: ScreenWallpaper | null): void => {
    wallpaper = screen;
    if (screen) stopTheme = theme.subscribe(syncScreen);
  };

  const markLoaded = (): void => {
    loaded = true;
  };
  const ready = Promise.race([
    load(ctx, options, () => disposed, markLoaded, onScreen),
    contextLost,
  ]).then(() => {
    if (!disposed) installDevTools(ctx);
  });

  return {
    ready,
    flyToScreen() {
      if (!loaded || disposed || settings.reducedMotion.value) return Promise.resolve();
      syncScreen();
      const flight = ctx.rig.flyToScreen();
      ctx.audio.play('whoosh', { duration: ctx.rig.flightDuration() });
      return flight;
    },
    flyToOrbit() {
      if (disposed || ctx.rig.mode === 'orbit') return Promise.resolve();
      if (settings.reducedMotion.value) return ctx.rig.flyToOrbit({ duration: 0 });
      ctx.audio.play('whoosh', { duration: ctx.rig.flightDuration() });
      return ctx.rig.flyToOrbit();
    },
    setPaused(paused) {
      if (paused) {
        ctx.rig.completeFlight();
      } else if (loaded && !disposed && ctx.ticker.isPaused) {
        syncScreen();
        ctx.renderer.render(ctx.scene, ctx.rig.camera);
      }
      ctx.ticker.setPaused(paused);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      rejectLoad = null;
      stopTheme?.();
      stopTheme = null;
      disposeRoomContext(ctx);
      delete (globalThis as { __room?: unknown }).__room;
    },
  };
}

async function load(
  ctx: RoomContext,
  options: RoomOptions,
  isDisposed: () => boolean,
  markLoaded: () => void,
  onScreen: (wallpaper: ScreenWallpaper | null) => void,
): Promise<void> {
  const gltf = await loadRoomGltf({
    source: options.glb ?? roomUrl,
    expectedBytes: roomMeta.bytes,
    onProgress: options.onProgress,
  });
  if (isDisposed()) return;

  const room = gltf.scene;
  const lighting = createLighting(readLightingKind(room), {
    quality: ctx.quality,
    requestShadowUpdate: () => {
      ctx.renderer.invalidateShadows();
      ctx.ticker.requestFrame();
    },
  });
  lighting.apply(room, ctx.scene);
  ctx.scene.add(room);
  ctx.room = room;
  ctx.lighting = lighting;

  await compileScene(ctx.renderer.renderer, ctx.scene, ctx.rig.camera, options.onProgress);
  if (isDisposed()) return;

  // Behaviors: one per node marked with `extras.behavior` (see ./behaviors for the registry).
  // They animate through the ticker, redraw the shadow map after moving a shadow caster, and
  // report clicks through `ctx.callbacks`. The InteractionManager routes the pointer and the
  // keyboard to them while the app phase is `room`.
  ctx.behaviors = createBehaviors(room, {
    ticker: ctx.ticker,
    ambient: ctx.ambient,
    audio: ctx.audio,
    callbacks: ctx.callbacks,
    features: options.features ?? appFeatures,
    quality: ctx.quality,
    invalidateShadows: () => ctx.lighting?.invalidateShadows(),
    // The window's photo, if `pnpm backdrop` made one: fetched by the behavior from here on.
    backdropPhoto: findBackdropPhoto(ctx.quality.tier, prefersSaveData()),
    loadTexture: loadImageTexture,
  });
  // The computer's screen: the flights' target, and the desktop's wallpaper on it.
  onScreen(attachScreen(ctx));
  ctx.interaction = new InteractionManager({
    canvas: ctx.canvas,
    camera: ctx.rig.camera,
    behaviors: ctx.behaviors,
    ticker: ctx.ticker,
    phase: options.phase ?? appPhase,
  });

  // Draw the first frame now (and the shadow map with it), so the canvas has the room in it
  // before the page fades it in.
  ctx.renderer.render(ctx.scene, ctx.rig.camera);
  ctx.ticker.requestFrame();
  // From here a lost context goes to `onContextLost` instead of rejecting `ready`.
  markLoaded();
}

/**
 * Points the camera rig at the `focusScreen` node (its world transform, and its `width` and
 * `height` in meters) and puts the wallpaper texture on it. Returns the texture's painter, or
 * null when the room has no screen or Canvas 2D is unavailable.
 */
function attachScreen(ctx: RoomContext): ScreenWallpaper | null {
  const node: Object3D | undefined = ctx.behaviors.find((b) => b.behavior === 'focusScreen')?.node;
  if (!node) return null;
  const width = Number(node.userData.width);
  const height = Number(node.userData.height);
  if (!(width > 0 && height > 0)) return null;
  node.updateWorldMatrix(true, false);
  ctx.rig.setScreen({
    center: node.getWorldPosition(new Vector3()),
    quaternion: node.getWorldQuaternion(new Quaternion()),
    width,
    height,
  });
  return ScreenWallpaper.attach(node, screenPixels(ctx));
}

/**
 * The screen texture's size for the viewport now: one texel per device pixel of the canvas where
 * the display covers the view at the end of the flight, capped per tier (`screenTextureSize`).
 */
function screenPixels(ctx: RoomContext): PixelSize {
  return screenTextureSize({
    width: ctx.sizes.width,
    height: ctx.sizes.height,
    pixelRatio: ctx.renderer.fullPixelRatio,
    visible: ctx.rig.screenFraction(),
    aspect: ctx.rig.screenAspect() ?? 1,
    maxSide: SCREEN_TEXTURE_MAX_SIDE[ctx.quality.tier],
  });
}

/** `?e2e` exposes the test hook and `#debug` (or `?debug`) opens the debug panel. */
function installDevTools(ctx: RoomContext): void {
  const search = new URLSearchParams(globalThis.location?.search ?? '');
  if (search.has('e2e')) {
    void import('./debug/testHook').then(({ installTestHook }) => installTestHook(ctx));
  }
  if (search.has('debug') || /debug/.test(globalThis.location?.hash ?? '')) {
    void import('./debug/DebugPanel').then(({ createDebugPanel }) => createDebugPanel(ctx));
  }
}
