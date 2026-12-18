/**
 * Routes the pointer and the keyboard to the room's behaviors.
 *
 * Pointer: one passive `pointermove` listener on the canvas, plus press, release, cancel and
 * leave. Events only record where the pointer is; the raycast runs in the next animation frame,
 * at most once per frame, and only when the pointer or the camera moved. Rays test the
 * behaviors' meshes only, never the whole scene, and a hit resolves to its behavior by walking
 * up the parents to the first node with one.
 *
 * Click or drag: a press released less than `DRAG_THRESHOLD` pixels from where it started, never
 * having gone further, is a click (a tap, on touch). Anything else is an orbit drag and never
 * clicks; nothing hovers while it lasts. A second finger makes the whole gesture a pinch. A touch
 * never hovers, so nothing stays highlighted after a tap.
 *
 * Keyboard: one `keydown` and one `keyup` listener, attached only while the app phase is `room`.
 * Repeats are dropped, and every behavior hears `onKey(code, down)`.
 */

import {
  type Camera,
  type Intersection,
  type Mesh,
  type Object3D,
  Raycaster,
  Vector2,
} from 'three';
import type { AppPhase } from '../../app/state';
import type { Behavior } from '../behaviors/types';
import type { FrameUpdater } from '../core/Ticker';

/** Pointer travel (CSS pixels) that turns a press into an orbit drag. */
export const DRAG_THRESHOLD = 6;

/** The app phase, as a signal (`appState.phase` fits). */
export interface PhaseSource {
  readonly value: AppPhase;
  subscribe(listener: (phase: AppPhase) => void): () => void;
}

export interface InteractionOptions {
  canvas: HTMLCanvasElement;
  camera: Camera;
  behaviors: readonly Behavior[];
  /** The render loop: the manager checks the camera on every frame drawn. */
  ticker: { add(updater: FrameUpdater): () => void };
  /** Input reaches the behaviors only while this is `room`. */
  phase: PhaseSource;
  /** Where key events are heard. Defaults to `window`. */
  keyTarget?: EventTarget;
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame?: (handle: number) => void;
}

interface Press {
  x: number;
  y: number;
  /** It travelled past the threshold, or it is part of a multi-touch gesture. */
  dragging: boolean;
}

interface Spot {
  x: number;
  y: number;
  pointerType: string;
}

/**
 * The behavior that owns `object`: the first node up the parents that has one. A node marked
 * with a behavior the runtime does not implement stops the walk (it owns its subtree).
 */
export function resolveBehavior(
  object: Object3D | null,
  byNode: ReadonlyMap<Object3D, Behavior>,
): Behavior | null {
  for (let node = object; node; node = node.parent) {
    const behavior = byNode.get(node);
    if (behavior) return behavior;
    if (typeof node.userData.behavior === 'string') return null;
  }
  return null;
}

const travel = (press: Press, event: { clientX: number; clientY: number }): number =>
  Math.hypot(event.clientX - press.x, event.clientY - press.y);

/** Typing in a field must not press the room's keys. */
function isEditable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.tagName !== 'string') return false;
  return element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName);
}

export class InteractionManager {
  /** Raycasts since start: the debug panel and the test hook read it. */
  raycasts = 0;
  readonly behaviors: readonly Behavior[];

  private readonly canvas: HTMLCanvasElement;
  private readonly camera: Camera;
  private readonly keyTarget: EventTarget;
  private readonly raf: (callback: FrameRequestCallback) => number;
  private readonly caf: (handle: number) => void;
  private readonly byNode = new Map<Object3D, Behavior>();
  private readonly targets: Object3D[] = [];
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly hits: Intersection[] = [];
  private readonly presses = new Map<number, Press>();
  private readonly heldKeys = new Set<string>();
  /** The camera's world and projection matrices at the last check. */
  private readonly lastView = new Float64Array(32).fill(Number.NaN);
  private readonly stopWatching: () => void;
  private readonly stopPhase: () => void;
  private hoveredBehavior: Behavior | null = null;
  /** Where a hovering pointer (mouse or pen) rests over the canvas, or null. */
  private pointer: Spot | null = null;
  private pendingClick: Spot | null = null;
  private dirty = false;
  private frame = 0;
  private active = false;
  private disposed = false;

  constructor(options: InteractionOptions) {
    this.canvas = options.canvas;
    this.camera = options.camera;
    this.behaviors = options.behaviors;
    this.keyTarget = options.keyTarget ?? (globalThis as EventTarget);
    this.raf = options.requestAnimationFrame ?? ((cb) => globalThis.requestAnimationFrame(cb));
    this.caf = options.cancelAnimationFrame ?? ((h) => globalThis.cancelAnimationFrame(h));

    for (const behavior of this.behaviors) {
      this.byNode.set(behavior.node, behavior);
      if (behavior.pointer === 'none') continue;
      behavior.node.traverse((object) => {
        if ((object as Mesh).isMesh) this.targets.push(object);
      });
    }

    const canvas = this.canvas;
    const passive = { passive: true } as const;
    canvas.addEventListener('pointermove', this.onPointerMove, passive);
    canvas.addEventListener('pointerdown', this.onPointerDown, passive);
    canvas.addEventListener('pointerup', this.onPointerUp, passive);
    canvas.addEventListener('pointercancel', this.onPointerCancel, passive);
    canvas.addEventListener('pointerleave', this.onPointerLeave, passive);

    this.camera.updateMatrixWorld();
    this.viewChanged();
    this.stopWatching = options.ticker.add(this.watchCamera);
    // `subscribe` calls back at once with the current phase.
    this.stopPhase = options.phase.subscribe((phase) => this.setActive(phase === 'room'));
  }

  /** Whether input reaches the behaviors (the app phase is `room`). */
  get isActive(): boolean {
    return this.active;
  }

  get hovered(): Behavior | null {
    return this.hoveredBehavior;
  }

  get hoveredName(): string | null {
    return this.hoveredBehavior?.node.name ?? null;
  }

  /** Whether an orbit drag (or a pinch) is under way. */
  get isDragging(): boolean {
    for (const press of this.presses.values()) {
      if (press.dragging) return true;
    }
    return false;
  }

  /** The behavior under a viewport point (CSS pixels). One raycast. */
  pick(clientX: number, clientY: number): Behavior | null {
    const rect = this.canvas.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.hits.length = 0;
    this.raycasts += 1;
    this.raycaster.intersectObjects(this.targets, false, this.hits);
    const hit = this.hits[0];
    return hit ? resolveBehavior(hit.object, this.byNode) : null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.setActive(false);
    this.disposed = true;
    this.stopPhase();
    this.stopWatching();
    const canvas = this.canvas;
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerCancel);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    if (this.frame !== 0) this.caf(this.frame);
    this.frame = 0;
    this.presses.clear();
  }

  // --- Pointer ----------------------------------------------------------------------------------

  private readonly onPointerDown = (event: PointerEvent): void => {
    const multi = this.presses.size > 0;
    // A second finger makes the gesture a pinch: nothing in it clicks.
    if (multi) {
      for (const press of this.presses.values()) press.dragging = true;
    }
    this.presses.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      // Only the primary button clicks.
      dragging: multi || event.button !== 0,
    });
    if (event.pointerType !== 'touch') this.track(event);
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const press = this.presses.get(event.pointerId);
    if (press && !press.dragging && travel(press, event) >= DRAG_THRESHOLD) {
      press.dragging = true;
      // The view is about to turn under the pointer: nothing hovers during an orbit.
      this.setHovered(null);
    }
    if (event.pointerType !== 'touch') this.track(event);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const press = this.presses.get(event.pointerId);
    this.presses.delete(event.pointerId);
    if (!press) return;
    if (!press.dragging && travel(press, event) < DRAG_THRESHOLD) {
      this.pendingClick = { x: event.clientX, y: event.clientY, pointerType: event.pointerType };
      this.invalidate();
    } else if (event.pointerType !== 'touch') {
      // The orbit ended: hover again wherever the pointer rests.
      this.track(event);
    }
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.presses.delete(event.pointerId);
  };

  private readonly onPointerLeave = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || this.presses.has(event.pointerId)) return;
    this.pointer = null;
    this.setHovered(null);
  };

  /** Records where a hovering pointer is and asks for a raycast, unless an orbit runs. */
  private track(event: PointerEvent): void {
    this.pointer = { x: event.clientX, y: event.clientY, pointerType: event.pointerType };
    if (!this.isDragging) this.invalidate();
  }

  /** Asks for a raycast in the next animation frame. Many calls, one raycast. */
  private invalidate(): void {
    if (!this.active) return;
    this.dirty = true;
    if (this.frame === 0) this.frame = this.raf(this.flush);
  }

  private readonly flush = (): void => {
    this.frame = 0;
    if (!this.dirty || !this.active) return;
    this.dirty = false;
    const click = this.pendingClick;
    this.pendingClick = null;
    // A hover raycast asked for before an orbit started is moot now.
    const spot = click ?? (this.isDragging ? null : this.pointer);
    if (!spot) return;

    const hit = this.pick(spot.x, spot.y);
    const target = hit?.pointer === 'interactive' ? hit : null;
    if (spot.pointerType !== 'touch' && this.pointer && !this.isDragging) this.setHovered(target);
    if (click && target) target.onClick?.({ pointerType: click.pointerType });
  };

  /** Runs on every frame drawn: a camera that moved under a resting pointer needs a raycast. */
  private readonly watchCamera = (): boolean => {
    this.camera.updateMatrixWorld();
    if (this.viewChanged() && this.pointer && !this.isDragging) this.invalidate();
    return false;
  };

  private viewChanged(): boolean {
    const world = this.camera.matrixWorld.elements;
    const projection = this.camera.projectionMatrix.elements;
    const last = this.lastView;
    let changed = false;
    for (let i = 0; i < 16; i++) {
      const w = world[i] ?? 0;
      const p = projection[i] ?? 0;
      if (last[i] !== w || last[i + 16] !== p) changed = true;
      last[i] = w;
      last[i + 16] = p;
    }
    return changed;
  }

  private setHovered(next: Behavior | null): void {
    const previous = this.hoveredBehavior;
    if (previous === next) return;
    this.hoveredBehavior = next;
    previous?.onHoverLeave?.();
    next?.onHoverEnter?.();
    this.canvas.style.cursor = next ? 'pointer' : '';
  }

  // --- Keyboard and phase -----------------------------------------------------------------------

  private setActive(active: boolean): void {
    if (this.active === active || this.disposed) return;
    this.active = active;
    const target = this.keyTarget;
    if (active) {
      target.addEventListener('keydown', this.onKeyDown as EventListener);
      target.addEventListener('keyup', this.onKeyUp as EventListener);
      target.addEventListener('blur', this.releaseKeys);
      if (this.pointer) this.invalidate();
    } else {
      target.removeEventListener('keydown', this.onKeyDown as EventListener);
      target.removeEventListener('keyup', this.onKeyUp as EventListener);
      target.removeEventListener('blur', this.releaseKeys);
      this.releaseKeys();
      this.setHovered(null);
      this.pendingClick = null;
      this.dirty = false;
    }
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat || event.isComposing || isEditable(event.target)) return;
    const code = event.code;
    if (!code || this.heldKeys.has(code)) return;
    this.heldKeys.add(code);
    this.routeKey(code, true);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (!this.heldKeys.delete(event.code)) return;
    this.routeKey(event.code, false);
  };

  /** Lets go of every held key: the window lost focus, or the room stopped taking input. */
  private readonly releaseKeys = (): void => {
    const codes = [...this.heldKeys];
    this.heldKeys.clear();
    for (const code of codes) this.routeKey(code, false);
  };

  private routeKey(code: string, down: boolean): void {
    for (const behavior of this.behaviors) behavior.onKey?.(code, down);
  }
}
