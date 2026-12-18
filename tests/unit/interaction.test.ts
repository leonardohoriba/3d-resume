import { type Signal, signal } from '@preact/signals-core';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PerspectiveCamera,
} from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppPhase } from '../../src/app/state';
import type { Behavior, PointerRole } from '../../src/room/behaviors/types';
import type { FrameUpdater } from '../../src/room/core/Ticker';
import {
  DRAG_THRESHOLD,
  InteractionManager,
  resolveBehavior,
} from '../../src/room/interaction/InteractionManager';

/** A behavior that records what reaches it. */
function fakeBehavior(node: Object3D, pointer: PointerRole = 'interactive') {
  return {
    behavior: 'hoverScale',
    node,
    label: null,
    pointer,
    onHoverEnter: vi.fn(),
    onHoverLeave: vi.fn(),
    onClick: vi.fn(),
    onKey: vi.fn(),
    dispose: vi.fn(),
  } satisfies Behavior;
}

/** A node with its mesh on a child, as in the room GLB, as a 1 m box at `z`. */
function propAt(name: string, x: number, z = 0): Group {
  const node = new Group();
  node.name = name;
  node.userData.behavior = 'hoverScale';
  node.position.set(x, 0, z);
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  mesh.name = `${name}Mesh`;
  node.add(mesh);
  node.updateMatrixWorld(true);
  return node;
}

describe('resolveBehavior', () => {
  it('walks up the parents to the first node with a behavior', () => {
    const node = propAt('Mug', 0);
    const deeper = new Group();
    const mesh = node.children[0] as Mesh;
    node.remove(mesh);
    node.add(deeper);
    deeper.add(mesh);
    const mug = fakeBehavior(node);
    const byNode = new Map<Object3D, Behavior>([[node, mug]]);
    expect(resolveBehavior(mesh, byNode)).toBe(mug);
    expect(resolveBehavior(node, byNode)).toBe(mug);
    expect(resolveBehavior(new Group(), byNode)).toBeNull();
    expect(resolveBehavior(null, byNode)).toBeNull();
  });

  it('stops at a node whose behavior has no runtime code', () => {
    const outer = propAt('Shelf', 0);
    const inner = propAt('Curtain', 0);
    inner.userData.behavior = 'cloth';
    outer.add(inner);
    const byNode = new Map<Object3D, Behavior>([[outer, fakeBehavior(outer)]]);
    expect(resolveBehavior(inner.children[0] as Object3D, byNode)).toBeNull();
  });
});

describe('InteractionManager', () => {
  const SIZE = 200;
  let canvas: HTMLCanvasElement;
  let keys: EventTarget;
  let frames: FrameRequestCallback[];
  let watchers: FrameUpdater[];
  let camera: PerspectiveCamera;
  let phase: Signal<AppPhase>;
  let managers: InteractionManager[];

  /** Runs the pending animation frames (the manager raycasts in them). */
  const nextFrame = (): void => {
    const pending = frames;
    frames = [];
    for (const cb of pending) cb(0);
  };

  /** Runs the per-frame updaters, as the ticker does when it draws a frame. */
  const drawFrame = (): void => {
    for (const watch of watchers) watch(0.016, 0);
  };

  const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): void => {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        clientX: x,
        clientY: y,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        ...init,
      }),
    );
  };

  const key = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}): void => {
    keys.dispatchEvent(new KeyboardEvent(type, { code, ...init }));
  };

  const make = (behaviors: Behavior[]): InteractionManager => {
    const manager = new InteractionManager({
      canvas,
      camera,
      behaviors,
      ticker: {
        add: (updater) => {
          watchers.push(updater);
          return () => {
            watchers = watchers.filter((w) => w !== updater);
          };
        },
      },
      phase,
      keyTarget: keys,
      requestAnimationFrame: (cb) => frames.push(cb),
      cancelAnimationFrame: () => {},
    });
    managers.push(manager);
    return manager;
  };

  beforeEach(() => {
    canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: SIZE, bottom: SIZE, width: SIZE, height: SIZE }) as DOMRect;
    keys = new EventTarget();
    frames = [];
    watchers = [];
    managers = [];
    phase = signal<AppPhase>('room');
    // Looking down -Z from z = 5: the canvas center sees the origin.
    camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.updateMatrixWorld();
  });

  afterEach(() => {
    for (const manager of managers) manager.dispose();
  });

  it('hovers what is under the pointer, with the pointer cursor, and leaves it', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    const manager = make([mug]);
    pointer('pointermove', 100, 100);
    expect(mug.onHoverEnter).not.toHaveBeenCalled(); // The raycast waits for the frame.
    nextFrame();
    expect(mug.onHoverEnter).toHaveBeenCalledTimes(1);
    expect(manager.hoveredName).toBe('Mug');
    expect(canvas.style.cursor).toBe('pointer');

    pointer('pointermove', 5, 5);
    nextFrame();
    expect(mug.onHoverLeave).toHaveBeenCalledTimes(1);
    expect(manager.hovered).toBeNull();
    expect(canvas.style.cursor).toBe('');

    pointer('pointermove', 100, 100);
    nextFrame();
    pointer('pointerleave', 100, 100);
    expect(mug.onHoverLeave).toHaveBeenCalledTimes(2);
  });

  it('raycasts at most once per frame, and only after the pointer or the camera moved', () => {
    const manager = make([fakeBehavior(propAt('Mug', 0))]);
    for (let x = 90; x < 110; x += 2) pointer('pointermove', x, 100);
    expect(frames).toHaveLength(1);
    nextFrame();
    expect(manager.raycasts).toBe(1);

    // Frames drawn with nothing moving cost nothing.
    drawFrame();
    nextFrame();
    drawFrame();
    nextFrame();
    expect(manager.raycasts).toBe(1);

    // The camera moved under the resting pointer.
    camera.position.x = 0.5;
    drawFrame();
    nextFrame();
    expect(manager.raycasts).toBe(2);
  });

  it('lets a solid behavior hide what is behind it', () => {
    const front = fakeBehavior(propAt('Chair', 0, 1), 'solid');
    const back = fakeBehavior(propAt('Keyboard', 0, -1));
    const manager = make([front, back]);
    expect(manager.pick(100, 100)).toBe(front);
    pointer('pointermove', 100, 100);
    nextFrame();
    expect(back.onHoverEnter).not.toHaveBeenCalled();
    expect(manager.hovered).toBeNull();
    expect(canvas.style.cursor).toBe('');
  });

  it('never tests a `none` behavior, nor anything outside the behaviors', () => {
    const sky = fakeBehavior(propAt('Backdrop', 0, -2), 'none');
    const mug = fakeBehavior(propAt('Mug', 0, -4));
    const manager = make([sky, mug]);
    // A plain mesh in front of everything is not a target: it is not a behavior.
    const wall = propAt('Wall', 0, 2);
    wall.userData = {};
    expect(manager.pick(100, 100)).toBe(mug);
  });

  it(`clicks when the press travels less than ${DRAG_THRESHOLD} px`, () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    make([mug]);
    pointer('pointerdown', 100, 100);
    pointer('pointermove', 103, 101);
    pointer('pointerup', 103, 101);
    nextFrame();
    expect(mug.onClick).toHaveBeenCalledTimes(1);
    expect(mug.onClick).toHaveBeenCalledWith({ pointerType: 'mouse' });
  });

  it('never clicks at the end of an orbit drag, even one that comes back', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    make([mug]);
    pointer('pointerdown', 100, 100);
    pointer('pointermove', 100 + DRAG_THRESHOLD, 100);
    pointer('pointermove', 100, 100);
    pointer('pointerup', 100, 100);
    nextFrame();
    expect(mug.onClick).not.toHaveBeenCalled();

    // Released far away without any move event in between.
    pointer('pointerdown', 100, 100);
    pointer('pointerup', 100, 100 + DRAG_THRESHOLD);
    nextFrame();
    expect(mug.onClick).not.toHaveBeenCalled();
  });

  it('drops hover during an orbit drag and finds it again after', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    const manager = make([mug]);
    pointer('pointermove', 100, 100);
    nextFrame();
    pointer('pointerdown', 100, 100);
    pointer('pointermove', 120, 100);
    expect(mug.onHoverLeave).toHaveBeenCalledTimes(1);
    const raycasts = manager.raycasts;
    pointer('pointermove', 140, 100);
    camera.position.x = 0.3;
    drawFrame();
    nextFrame();
    expect(manager.raycasts).toBe(raycasts);
    pointer('pointerup', 100, 100);
    nextFrame();
    expect(mug.onClick).not.toHaveBeenCalled();
    expect(mug.onHoverEnter).toHaveBeenCalledTimes(2);
  });

  it('clicks only with the primary button', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    make([mug]);
    pointer('pointerdown', 100, 100, { button: 2 });
    pointer('pointerup', 100, 100, { button: 2 });
    nextFrame();
    expect(mug.onClick).not.toHaveBeenCalled();
  });

  it('turns a tap into a click, without any hover', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    const manager = make([mug]);
    const touch = { pointerType: 'touch' };
    pointer('pointermove', 100, 100, touch);
    pointer('pointerdown', 100, 100, touch);
    pointer('pointerup', 101, 100, touch);
    nextFrame();
    expect(mug.onClick).toHaveBeenCalledWith({ pointerType: 'touch' });
    expect(mug.onHoverEnter).not.toHaveBeenCalled();
    expect(manager.hovered).toBeNull();
    expect(canvas.style.cursor).toBe('');
  });

  it('never clicks during a pinch', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    make([mug]);
    pointer('pointerdown', 100, 100, { pointerType: 'touch', pointerId: 1 });
    pointer('pointerdown', 120, 100, { pointerType: 'touch', pointerId: 2 });
    pointer('pointerup', 120, 100, { pointerType: 'touch', pointerId: 2 });
    pointer('pointerup', 100, 100, { pointerType: 'touch', pointerId: 1 });
    nextFrame();
    expect(mug.onClick).not.toHaveBeenCalled();
  });

  it('routes keys only while the app phase is `room`', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    phase.value = 'loading';
    const manager = make([mug]);
    key('keydown', 'KeyV');
    key('keyup', 'KeyV');
    expect(mug.onKey).not.toHaveBeenCalled();

    phase.value = 'room';
    expect(manager.isActive).toBe(true);
    key('keydown', 'KeyV');
    expect(mug.onKey).toHaveBeenLastCalledWith('KeyV', true);
    key('keydown', 'KeyV', { repeat: true });
    key('keydown', 'KeyV');
    expect(mug.onKey).toHaveBeenCalledTimes(1);

    // Leaving the room lets go of held keys, then hears nothing.
    phase.value = 'entering';
    expect(mug.onKey).toHaveBeenLastCalledWith('KeyV', false);
    key('keydown', 'KeyC');
    key('keyup', 'KeyV');
    phase.value = 'os';
    key('keydown', 'KeyC');
    expect(mug.onKey).toHaveBeenCalledTimes(2);
  });

  it('ignores pointer input outside the `room` phase too', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    make([mug]);
    pointer('pointermove', 100, 100);
    nextFrame();
    phase.value = 'entering';
    expect(mug.onHoverLeave).toHaveBeenCalledTimes(1);
    pointer('pointerdown', 100, 100);
    pointer('pointerup', 100, 100);
    nextFrame();
    expect(mug.onClick).not.toHaveBeenCalled();
  });

  it('lets go of held keys when the window loses focus, and ignores typing in fields', () => {
    keys = document.body;
    const mug = fakeBehavior(propAt('Mug', 0));
    make([mug]);
    key('keydown', 'ControlLeft');
    keys.dispatchEvent(new Event('blur'));
    expect(mug.onKey).toHaveBeenLastCalledWith('ControlLeft', false);

    const input = document.createElement('input');
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
    expect(mug.onKey).toHaveBeenCalledTimes(2);
    input.remove();
  });

  it('removes every listener on dispose', () => {
    const mug = fakeBehavior(propAt('Mug', 0));
    const manager = make([mug]);
    manager.dispose();
    pointer('pointermove', 100, 100);
    pointer('pointerdown', 100, 100);
    pointer('pointerup', 100, 100);
    nextFrame();
    key('keydown', 'KeyV');
    expect(frames).toHaveLength(0);
    expect(watchers).toHaveLength(0);
    expect(mug.onClick).not.toHaveBeenCalled();
    expect(mug.onKey).not.toHaveBeenCalled();
  });
});
