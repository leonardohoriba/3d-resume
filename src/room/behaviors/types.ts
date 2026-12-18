/**
 * Behaviors bring the room's interactive nodes to life. The GLB marks a node with
 * `extras.behavior` (docs/room-contract.md); at load, the registry (`./index.ts`) builds one
 * `Behavior` per marked node with that behavior's factory, and the `InteractionManager` routes
 * the pointer and the keyboard to it.
 *
 * A behavior animates its node through the ticker: it calls `ticker.requestFrame()` when
 * something starts and returns `true` from its updater while it still moves. Ambient motion
 * (nobody asked for it) goes through `ambient` instead, which stops it under reduced motion.
 */

import type { Object3D, Texture } from 'three';
import type { Features } from '../../app/features';
import type { SoundPlayer } from '../audio/AudioManager';
import type { RoomCallbacks } from '../context';
import type { RoomBehavior } from '../contract';
import type { AmbientAnimation } from '../core/AmbientMotion';
import type { BackdropPhotoAsset } from '../core/backdropPhoto';
import type { QualityProfile } from '../core/quality';
import type { FrameUpdater } from '../core/Ticker';
import type { BehaviorParams } from '../interaction/extras';

export type { BehaviorParams } from '../interaction/extras';

/**
 * How the pointer treats a behavior's node:
 *
 * - `interactive`: hover and click reach it, with the pointer cursor;
 * - `solid`: it stops the pointer's ray (nothing behind it reacts) but does not react itself;
 * - `none`: rays pass through it.
 */
export type PointerRole = 'interactive' | 'solid' | 'none';

export interface PointerInfo {
  /** `mouse`, `pen` or `touch`. A touch never hovers. */
  pointerType: string;
}

export interface Behavior {
  readonly behavior: RoomBehavior;
  readonly node: Object3D;
  readonly label: string | null;
  readonly pointer: PointerRole;
  onHoverEnter?(): void;
  onHoverLeave?(): void;
  /** A click or a tap: the pointer went down and up on the node without dragging. */
  onClick?(info: PointerInfo): void;
  /**
   * A physical key went down or up (`KeyboardEvent.code`). Every behavior hears every key while
   * the room is the active view; key repeat is already filtered out.
   */
  onKey?(code: string, down: boolean): void;
  /** A snapshot of the behavior's state for `#debug` and the `?e2e` test hook. */
  inspect?(): Record<string, unknown>;
  dispose(): void;
}

/** What a behavior may use. Built once per room by `createRoom`. */
export interface BehaviorContext {
  readonly ticker: {
    add(updater: FrameUpdater): () => void;
    requestFrame(): void;
  };
  readonly ambient: {
    add(animation: AmbientAnimation): () => void;
    /** False under reduced motion: show changes at once instead of animating them. */
    readonly allowed: boolean;
  };
  /** Redraws the shadow map on the next frame. A no-op without shadows (low tier, baked). */
  invalidateShadows(): void;
  /** Read at call time: the app (or the test hook) may replace a callback later. */
  readonly callbacks: RoomCallbacks;
  readonly audio: SoundPlayer;
  readonly features: Features;
  readonly quality: QualityProfile;
  /** The photo for the window (`backdrop`), or null to keep the GLB's own view. */
  readonly backdropPhoto: BackdropPhotoAsset | null;
  /** Loads an image as a color texture (the backdrop photo). */
  loadTexture(url: string): Promise<Texture>;
}

/** One marked node, as the factory receives it. */
export interface BehaviorTarget<B extends RoomBehavior = RoomBehavior> {
  node: Object3D;
  behavior: B;
  params: BehaviorParams<B>;
  label: string | null;
}

export type BehaviorFactory<B extends RoomBehavior = RoomBehavior> = (
  target: BehaviorTarget<B>,
  ctx: BehaviorContext,
) => Behavior;
