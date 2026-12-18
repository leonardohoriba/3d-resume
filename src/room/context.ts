/**
 * Everything one room instance owns, passed explicitly to whoever needs it. There are no
 * singletons: `createRoom` builds one context, and disposing it releases everything.
 */

import { type Object3D, Scene } from 'three';
import { AudioManager } from './audio/AudioManager';
import type { Behavior } from './behaviors/types';
import type { RoomMeta } from './contract';
import { AmbientMotion, type BooleanSource } from './core/AmbientMotion';
import { CameraRig } from './core/CameraRig';
import type { QualityProfile } from './core/quality';
import { RendererSystem } from './core/RendererSystem';
import { type Size, Sizes } from './core/Sizes';
import { Ticker } from './core/Ticker';
import type { InteractionManager } from './interaction/InteractionManager';
import type { LightingMode } from './lighting';
import { disposeObject } from './lighting/materials';

/**
 * The canvas clear color: only visible where no geometry covers the view (never at the allowed
 * orbit poses). It matches the lit wall, so a gap would read as more wall.
 */
export const ROOM_CLEAR_COLOR = '#d8c2a4';

/**
 * What the room tells the rest of the app. The behaviors read them at call time, so they may be
 * replaced after the room is built.
 */
export interface RoomCallbacks {
  /** The visitor clicked the computer (the `focusScreen` node). */
  onScreenActivate?: () => void;
  /** The pointer started hovering the computer: a good moment to preload the desktop. */
  onScreenHover?: () => void;
  /** The visitor clicked the radio (`toggleMusic`). */
  onMusicToggle?: () => void;
}

export interface RoomContext {
  readonly canvas: HTMLCanvasElement;
  readonly quality: QualityProfile;
  readonly meta: RoomMeta;
  readonly scene: Scene;
  readonly renderer: RendererSystem;
  readonly rig: CameraRig;
  readonly ticker: Ticker;
  readonly sizes: Sizes;
  readonly callbacks: RoomCallbacks;
  /** Sound effects; the AudioContext only exists after the first user gesture. */
  readonly audio: AudioManager;
  /** Ambient animations: off under reduced motion, capped at 30 fps on the low tier. */
  readonly ambient: AmbientMotion;
  /** The loaded GLB's root. Null until the room has loaded. */
  room: Object3D | null;
  /** Null until the room has loaded. */
  lighting: LightingMode | null;
  /** One per interactive node. Empty until the room has loaded. */
  behaviors: Behavior[];
  /** Pointer and keyboard input. Null until the room has loaded. */
  interaction: InteractionManager | null;
}

export interface RoomContextOptions {
  quality: QualityProfile;
  meta: RoomMeta;
  callbacks: RoomCallbacks;
  onContextLost: () => void;
  /** The visitor's mute setting. */
  muted: { readonly value: boolean };
  /** The system's reduced-motion preference: true stops ambient animations. */
  reducedMotion: BooleanSource;
}

export function createRoomContext(
  canvas: HTMLCanvasElement,
  options: RoomContextOptions,
): RoomContext {
  const scene = new Scene();
  const renderer = new RendererSystem(canvas, {
    quality: options.quality,
    clearColor: ROOM_CLEAR_COLOR,
    onContextLost: options.onContextLost,
  });
  const rig = new CameraRig(canvas, options.meta.camera);

  const ticker: Ticker = new Ticker({
    render: () => renderer.render(scene, rig.camera),
    onFrameTime: (ms) => {
      if (renderer.sampleFrame(ms)) ticker.requestFrame();
    },
    ambientFps: options.quality.ambientFps,
  });
  // Damping keeps frames coming until the camera settles; any camera move asks for a frame.
  ticker.add((delta) => rig.update(delta));
  rig.controls.addEventListener('change', () => ticker.requestFrame());

  const resize = ({ width, height, devicePixelRatio }: Size): void => {
    renderer.setSize(width, height, devicePixelRatio);
    rig.setAspect(width / height);
    ticker.requestFrame();
  };
  const sizes = new Sizes(canvas, resize);
  resize(sizes);

  return {
    canvas,
    quality: options.quality,
    meta: options.meta,
    scene,
    renderer,
    rig,
    ticker,
    sizes,
    callbacks: options.callbacks,
    audio: new AudioManager({ muted: options.muted }),
    ambient: new AmbientMotion(ticker, options.reducedMotion),
    room: null,
    lighting: null,
    behaviors: [],
    interaction: null,
  };
}

export function disposeRoomContext(ctx: RoomContext): void {
  ctx.interaction?.dispose();
  ctx.interaction = null;
  for (const behavior of ctx.behaviors) behavior.dispose();
  ctx.behaviors = [];
  ctx.ambient.dispose();
  ctx.audio.dispose();
  ctx.ticker.dispose();
  ctx.sizes.dispose();
  ctx.rig.dispose();
  ctx.lighting?.dispose();
  if (ctx.room) {
    ctx.scene.remove(ctx.room);
    disposeObject(ctx.room);
  }
  ctx.renderer.dispose();
}
