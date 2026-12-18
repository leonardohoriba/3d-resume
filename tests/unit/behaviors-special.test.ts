import { signal } from '@preact/signals-core';
import {
  AlwaysStencilFunc,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  EqualStencilFunc,
  FrontSide,
  Group,
  KeepStencilOp,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  PlaneGeometry,
  ReplaceStencilOp,
  ShaderMaterial,
  Texture,
  Vector3,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { features } from '../../src/app/features';
import { ui } from '../../src/content/ui-strings';
import { musicEnabled, roomFeatures, toggleMusicPlayer } from '../../src/hud/music';
import { createMusicPlayer, formatTime, MUSIC_PLAYER } from '../../src/hud/musicPlayer';
import {
  BACKDROP,
  backdrop,
  createWindowMask,
  findSkylineWindows,
  windowLitAt,
} from '../../src/room/behaviors/backdrop';
import { cloth } from '../../src/room/behaviors/cloth';
import { createLedBoard, type LedDisplay } from '../../src/room/behaviors/ledBoard';
import {
  BORDER_CELLS,
  DIGITS_3X5,
  HEARTBEAT,
  LED_ART_SIZE,
  LED_COLORS,
  LED_LOOP_SECONDS,
  LED_OFF,
  LED_SCENES,
  type LedFrame,
  ledCellAt,
  ledFrameAt,
  ledPositionAt,
  ledRestFrame,
  ledSceneFrame,
  ledTimeToNextScene,
  MONOGRAM_GLYPHS,
  STEAM_FRAMES,
} from '../../src/room/behaviors/ledFrames';
import { toggleMusic } from '../../src/room/behaviors/toggleMusic';
import type { BehaviorContext } from '../../src/room/behaviors/types';
import type { BackdropPhotoMeta } from '../../src/room/contract';
import { AmbientMotion } from '../../src/room/core/AmbientMotion';
import { qualityProfile } from '../../src/room/core/quality';
import type { AmbientUpdater, FrameUpdater } from '../../src/room/core/Ticker';
import {
  CLOTH,
  CLOTH_VERTEX_SHADER,
  type ClothMaterial,
  clothOffset,
  clothStrength,
} from '../../src/room/shaders/cloth';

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

  step(delta: number): void {
    this.elapsed += delta;
    for (const update of this.updaters) update(delta, this.elapsed);
    for (const update of this.ambient) update(delta, this.elapsed);
  }

  run(seconds: number, delta = 1 / 30): void {
    for (let t = 0; t < seconds - 1e-9; t += delta) this.step(delta);
  }
}

function setup(options: { reducedMotion?: boolean; music?: boolean } = {}) {
  const ticker = new FakeTicker();
  const reducedMotion = signal(options.reducedMotion ?? false);
  const ambient = new AmbientMotion(ticker, reducedMotion);
  const audio = { play: vi.fn() };
  const callbacks = { onMusicToggle: vi.fn() };
  const ctx: BehaviorContext = {
    ticker,
    ambient,
    audio,
    invalidateShadows: vi.fn(),
    callbacks,
    features: { music: options.music ?? false, terminal: true },
    quality: qualityProfile('high', false),
    backdropPhoto: null,
    loadTexture: vi.fn(),
  };
  return { ctx, ticker, reducedMotion, ambient, audio, callbacks };
}

/** An interactive node with its mesh on a child, as in the room GLB. */
function nodeWithMesh(name: string, mesh: Mesh): Group {
  const group = new Group();
  group.name = name;
  mesh.name = `${name}Mesh`;
  group.add(mesh);
  return group;
}

const VALID_CODES = new Set([LED_OFF, ...Object.keys(LED_COLORS)]);

function cell(frame: LedFrame, x: number, y: number): string {
  return frame.cells[y * LED_ART_SIZE + x] ?? '?';
}

/** The 3×5 block at (x, y) of a frame, as `#`/`.` rows. */
function block(frame: LedFrame, x: number, y: number, width = 3, height = 5): string[] {
  const rows: string[] = [];
  for (let dy = 0; dy < height; dy++) {
    let row = '';
    for (let dx = 0; dx < width; dx++) row += cell(frame, x + dx, y + dy) === LED_OFF ? '.' : '#';
    rows.push(row);
  }
  return rows;
}

// --- LED board ------------------------------------------------------------------------------------

describe('LED glyphs', () => {
  it('draws every digit as its own 3×5 bitmap', () => {
    const digits = Object.keys(DIGITS_3X5).sort();
    expect(digits).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    const seen = new Set<string>();
    for (const digit of digits) {
      const rows = DIGITS_3X5[digit] ?? [];
      expect(rows).toHaveLength(5);
      for (const row of rows) expect(row).toMatch(/^[#.]{3}$/);
      seen.add(rows.join('/'));
    }
    expect(seen.size).toBe(10);
  });

  it('draws the monogram with two-cell strokes, eight rows tall', () => {
    expect(MONOGRAM_GLYPHS.L).toHaveLength(8);
    expect(MONOGRAM_GLYPHS.H).toHaveLength(8);
    for (const row of MONOGRAM_GLYPHS.L) expect(row).toMatch(/^##[#.]{3}$/);
    for (const row of MONOGRAM_GLYPHS.H) expect(row).toMatch(/^##[#.]{2}##$/);
  });

  it('walks the 60 border cells clockwise from the top center', () => {
    expect(BORDER_CELLS).toHaveLength(60);
    const keys = new Set(BORDER_CELLS.map(([x, y]) => `${x},${y}`));
    expect(keys.size).toBe(60);
    for (const [x, y] of BORDER_CELLS) {
      expect(x === 0 || y === 0 || x === LED_ART_SIZE - 1 || y === LED_ART_SIZE - 1).toBe(true);
    }
    expect(BORDER_CELLS[0]).toEqual([LED_ART_SIZE / 2, 0]);
    expect(BORDER_CELLS[1]).toEqual([LED_ART_SIZE / 2 + 1, 0]);
    expect(BORDER_CELLS[59]).toEqual([LED_ART_SIZE / 2 - 1, 0]);
  });
});

describe('LED frames', () => {
  const at = new Date(2026, 10, 29, 9, 41, 7);

  it('sequences the scenes over one loop, and repeats', () => {
    expect(LED_LOOP_SECONDS).toBe(LED_SCENES.reduce((sum, s) => sum + s.duration, 0));
    const ids = LED_SCENES.map((s) => s.id);
    expect(ids).toEqual(['monogram', 'clock', 'coffee', 'heart']);
    let start = 0;
    for (const [index, scene] of LED_SCENES.entries()) {
      expect(ledPositionAt(start).index).toBe(index);
      expect(ledPositionAt(start).step).toBe(0);
      expect(ledPositionAt(start + scene.duration - 0.01).index).toBe(index);
      // No scene changes faster than four frames a second.
      expect(scene.fps).toBeLessThanOrEqual(4);
      start += scene.duration;
    }
    expect(ledPositionAt(LED_LOOP_SECONDS).index).toBe(0);
    expect(ledPositionAt(-0.5).index).toBe(LED_SCENES.length - 1);
    expect(ledPositionAt(LED_LOOP_SECONDS * 3 + 7.25)).toEqual(ledPositionAt(7.25));
  });

  it('knows how long until the next scene', () => {
    const first = LED_SCENES[0]?.duration ?? 0;
    expect(ledTimeToNextScene(0)).toBeCloseTo(first);
    expect(ledTimeToNextScene(first - 0.5)).toBeCloseTo(0.5);
    expect(ledTimeToNextScene(first)).toBeCloseTo(LED_SCENES[1]?.duration ?? 0);
  });

  it('builds full frames from valid color codes only', () => {
    for (let t = 0; t < LED_LOOP_SECONDS; t += 0.25) {
      const frame = ledFrameAt(t, at);
      expect(frame.cells).toHaveLength(LED_ART_SIZE * LED_ART_SIZE);
      for (const code of frame.cells) expect(VALID_CODES.has(code)).toBe(true);
    }
  });

  it('rests on the monogram, the loop’s first frame', () => {
    const rest = ledRestFrame(at);
    expect(rest).toEqual(ledFrameAt(0, at));
    expect(rest.scene).toBe('monogram');
    expect(rest.key).toBe('monogram:0');
    // The L's stem and the H's crossbar.
    expect(block(rest, 2, 3, 2, 8)).toEqual(Array(8).fill('##'));
    expect(block(rest, 8, 6, 6, 2)).toEqual(['######', '######']);
  });

  it('keeps equal keys for equal pictures, so the board skips repaints', () => {
    // Before the running light enters, the monogram does not change.
    const keys = new Set([0, 0.25, 0.5, 0.75].map((t) => ledFrameAt(t, at).key));
    expect(keys).toEqual(new Set(['monogram:0']));
    // The light runs across the underline, one new picture per step.
    const running = [1, 1.25, 1.5].map((t) => ledFrameAt(t, at));
    expect(new Set(running.map((f) => f.key)).size).toBe(3);
    expect(new Set(running.map((f) => f.cells)).size).toBe(3);
  });

  it('shows the clock: hours over minutes in the 3×5 font, seconds around the border', () => {
    const frame = ledSceneFrame(1, 0, at);
    expect(frame.scene).toBe('clock');
    expect(frame.key).toBe('clock:094107');
    expect(block(frame, 4, 2)).toEqual(DIGITS_3X5['0']);
    expect(block(frame, 9, 2)).toEqual(DIGITS_3X5['9']);
    expect(block(frame, 4, 9)).toEqual(DIGITS_3X5['4']);
    expect(block(frame, 9, 9)).toEqual(DIGITS_3X5['1']);
    const border = BORDER_CELLS.map(([x, y]) => cell(frame, x, y));
    expect(border.slice(0, 7)).toEqual(Array(7).fill('g'));
    expect(border[7]).toBe('G');
    expect(border.slice(8).every((code) => code === LED_OFF)).toBe(true);
    // A new second is a new picture.
    const next = ledSceneFrame(1, 0, new Date(2026, 10, 29, 9, 41, 8));
    expect(next.key).not.toBe(frame.key);
  });

  it('loops the steam and beats the heart', () => {
    const coffee = Array.from({ length: STEAM_FRAMES * 2 }, (_, step) =>
      ledSceneFrame(2, step, at),
    );
    expect(new Set(coffee.map((f) => f.key)).size).toBe(STEAM_FRAMES);
    expect(coffee[STEAM_FRAMES]?.cells).toBe(coffee[0]?.cells);

    const beats = HEARTBEAT.map((_, step) => ledSceneFrame(3, step, at).key);
    expect(beats).toEqual(HEARTBEAT.map((big) => (big ? 'heart:1' : 'heart:0')));
  });

  it('centers the art on a board of another size', () => {
    const frame = ledRestFrame(at);
    expect(ledCellAt(frame, 2, 3, 16, 16)).toBe('A');
    expect(ledCellAt(frame, 4, 5, 20, 20)).toBe('A');
    expect(ledCellAt(frame, 0, 0, 20, 20)).toBe(LED_OFF);
    expect(ledCellAt(frame, 0, 1, 12, 12)).toBe('A');
  });
});

describe('ledBoard', () => {
  const at = new Date(2026, 10, 29, 9, 41, 7);

  const make = (options: { reducedMotion?: boolean } = {}) => {
    const env = setup(options);
    const painted: string[] = [];
    const display: LedDisplay = { paint: (frame) => painted.push(frame.key), dispose: vi.fn() };
    const node = nodeWithMesh('LedScreen', new Mesh(new PlaneGeometry(), new MeshBasicMaterial()));
    const board = createLedBoard(
      { node, behavior: 'ledBoard', params: { columns: 16, rows: 16 }, label: 'LED board' },
      env.ctx,
      { display, now: () => at },
    );
    const state = () => board.inspect?.() as { scene: string; frame: string; driven: boolean };
    return { ...env, board, painted, display, state };
  };

  it('paints the monogram at once, then only when the frame changes', () => {
    const { ticker, painted, state } = make();
    expect(painted).toEqual(['monogram:0']);
    ticker.run(0.9);
    expect(painted).toEqual(['monogram:0']);
    ticker.run(LED_SCENES[0]?.duration ?? 0);
    expect(state().scene).toBe('clock');
    // About four repaints a second at most: the running light, then one per second.
    expect(painted.length).toBeLessThan(30);
    expect(painted.length).toBeGreaterThan(5);
  });

  it('shows one still frame under reduced motion', () => {
    const { ticker, painted, state } = make({ reducedMotion: true });
    ticker.run(20);
    expect(painted).toEqual(['monogram:0']);
    expect(state().driven).toBe(false);
  });

  it('goes back to the still monogram when motion stops', () => {
    const { ticker, painted, reducedMotion, state } = make();
    ticker.run(10);
    expect(state().scene).toBe('clock');
    reducedMotion.value = true;
    expect(state().scene).toBe('monogram');
    expect(painted.at(-1)).toBe('monogram:0');
  });

  it('skips to the next scene on click, moving or still', () => {
    const moving = make();
    moving.ticker.run(0.5);
    moving.board.onClick?.({ pointerType: 'mouse' });
    expect(moving.state().scene).toBe('clock');
    expect(moving.audio.play).toHaveBeenCalledWith('pop', { pitch: 1.35 });
    moving.ticker.run(0.5);
    expect(moving.state().scene).toBe('clock');

    const still = make({ reducedMotion: true });
    still.board.onClick?.({ pointerType: 'mouse' });
    expect(still.state().scene).toBe('clock');
    still.board.onClick?.({ pointerType: 'mouse' });
    expect(still.state().scene).toBe('coffee');
    expect(still.board.pointer).toBe('interactive');
  });

  it('paints into a canvas texture on a clone of the shared material', () => {
    // happy-dom has no 2D canvas: stand one in.
    const fake2d = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      rect: vi.fn(),
      fill: vi.fn(),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      globalCompositeOperation: 'source-over',
      fillStyle: '',
    };
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fake2d as unknown as CanvasRenderingContext2D);
    try {
      const env = setup();
      const shared = new MeshBasicMaterial({ vertexColors: true });
      const mesh = new Mesh(new PlaneGeometry(), shared);
      const node = nodeWithMesh('LedScreen', mesh);
      const board = createLedBoard(
        { node, behavior: 'ledBoard', params: { columns: 16, rows: 16 }, label: null },
        env.ctx,
        { now: () => at },
      );
      const material = mesh.material as MeshBasicMaterial;
      expect(material).not.toBe(shared);
      expect(material.vertexColors).toBe(false);
      expect(shared.map).toBeNull();
      const map = material.map as CanvasTexture;
      expect(map).toBeInstanceOf(CanvasTexture);
      expect(map.flipY).toBe(false);
      expect(map.magFilter).toBe(NearestFilter);
      expect((map.image as HTMLCanvasElement).width).toBe(16 * 16);
      expect(fake2d.drawImage).toHaveBeenCalled();
      board.dispose();
      expect(mesh.material).toBe(shared);
    } finally {
      getContext.mockRestore();
    }
  });
});

// --- Cloth ----------------------------------------------------------------------------------------

describe('cloth shader', () => {
  const us = [0, 0.13, 0.5, 0.77, 1];
  const times = [0, 0.4, 2.5, 7, 19.3, 61];

  it('never moves the pinned top edge (v = 0)', () => {
    for (const u of us) {
      for (const t of times) {
        const { along, across } = clothOffset(u, 0, t);
        expect(Math.abs(along)).toBe(0);
        expect(Math.abs(across)).toBe(0);
      }
    }
  });

  it('starts from the rest pose at time zero', () => {
    expect(clothStrength(0)).toEqual({ reach: 0, drift: 0 });
    for (const u of us) {
      for (const v of [0.2, 0.6, 1]) {
        const { along, across } = clothOffset(u, v, 0);
        expect(Math.abs(along) + Math.abs(across)).toBe(0);
      }
    }
  });

  it('moves more toward the hem, within its reach', () => {
    const peak = (v: number): number => {
      let max = 0;
      for (let t = CLOTH.rampUp; t < CLOTH.rampUp + 60; t += 0.37) {
        for (const u of us) max = Math.max(max, Math.abs(clothOffset(u, v, t).along));
      }
      return max;
    };
    const [top, middle, hem] = [peak(0.1), peak(0.5), peak(1)];
    expect(top).toBeLessThan(middle);
    expect(middle).toBeLessThan(hem);
    expect(hem).toBeLessThanOrEqual(CLOTH.reach + 1e-9);
    expect(hem).toBeGreaterThan(CLOTH.reach * 0.5);
    const amplitudes = CLOTH.waves.reduce((sum, w) => sum + w.amplitude, 0);
    expect(amplitudes).toBeCloseTo(1);
  });

  it('runs the same waves in the shader as in its TypeScript mirror', () => {
    expect(CLOTH_VERTEX_SHADER).toContain(`pow(clamp(uv.y, 0.0, 1.0), ${CLOTH.anchor})`);
    for (const w of [...CLOTH.waves, CLOTH.driftWave]) {
      expect(CLOTH_VERTEX_SHADER).toContain(`${w.u} * uv.x`);
      expect(CLOTH_VERTEX_SHADER).toMatch(new RegExp(`${w.speed}(\\.0)? \\* uTime`));
    }
  });
});

describe('cloth', () => {
  const make = (
    source: Material = new MeshLambertMaterial({ vertexColors: true }),
    reduced = false,
  ) => {
    const env = setup({ reducedMotion: reduced });
    source.transparent = true;
    source.opacity = 0.72;
    const mesh: Mesh = new Mesh(new PlaneGeometry(0.8, 1.4, 4, 4), source);
    const node = nodeWithMesh('Curtain', mesh);
    node.rotation.y = Math.PI / 2;
    const curtain = cloth(
      { node, behavior: 'cloth', params: { columns: 24, rows: 24 }, label: 'Curtain' },
      env.ctx,
    );
    const material = () => mesh.material as unknown as ClothMaterial;
    return { ...env, mesh, source, curtain, material };
  };

  it('swaps in the cloth shader with the Sheer look', () => {
    const { material, source, curtain } = make();
    const m = material();
    expect(m).toBeInstanceOf(ShaderMaterial);
    expect(m).not.toBe(source);
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.side).toBe(DoubleSide);
    expect(m.lights).toBe(true);
    expect(m.vertexColors).toBe(true);
    expect(m.uniforms.uOpacity.value).toBe(0.72);
    // The curtain's normal is its local +Z, turned a quarter around Y: +X, into the room.
    expect(m.uniforms.uNormal.value.distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-9);
    expect(m.uniforms.uAcross.value.distanceTo(new Vector3(0, 0, -1))).toBeLessThan(1e-9);
    expect(curtain.pointer).toBe('solid');
  });

  it('sways with the ambient clock and rests under reduced motion', () => {
    const { ticker, material, reducedMotion } = make();
    expect(material().uniforms.uReach.value).toBe(0);
    ticker.run(5);
    expect(material().uniforms.uTime.value).toBeCloseTo(5, 5);
    expect(material().uniforms.uReach.value).toBeGreaterThan(0);
    reducedMotion.value = true;
    expect(material().uniforms.uReach.value).toBe(0);
    expect(material().uniforms.uDrift.value).toBe(0);
  });

  it('stays unlit in a baked room and gives the material back on dispose', () => {
    const baked = make(new MeshBasicMaterial({ vertexColors: true }), true);
    expect(baked.material().lights).toBe(false);
    expect(baked.material().defines.CLOTH_UNLIT).toBe('');
    baked.ticker.run(3);
    expect(baked.material().uniforms.uReach.value).toBe(0);
    baked.curtain.dispose();
    expect(baked.mesh.material).toBe(baked.source);
  });
});

// --- Backdrop -------------------------------------------------------------------------------------

const OPENING = {
  center: [0, 1.6, 1.55] as [number, number, number],
  size: [1.8, 1.3] as [number, number],
  normal: [1, 0, 0] as [number, number, number],
};

/** A panorama with a sky quad and `windows` lit window quads, all in vertex colors. */
function panorama(windows: number): Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const quad = (x: number, y: number, size: number, color: Color): void => {
    const first = positions.length / 3;
    positions.push(x, y, 0, x + size, y, 0, x + size, y + size, 0, x, y + size, 0);
    for (let i = 0; i < 4; i++) colors.push(color.r, color.g, color.b);
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  quad(-5, -5, 10, new Color(0.4, 0.55, 0.8));
  for (let i = 0; i < windows; i++) quad(i * 0.2, 1, 0.05, BACKDROP.windowColor);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  const bytes = new Uint8Array(colors.map((c) => Math.round(c * 255)));
  geometry.setAttribute('color', new BufferAttribute(bytes, 3, true));
  geometry.setIndex(index);
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
}

describe('backdrop mask', () => {
  it('builds an invisible quad over the opening that writes the stencil', () => {
    const mask = createWindowMask(OPENING, 0);
    const material = mask.material as MeshBasicMaterial;
    expect(mask.position.toArray()).toEqual(OPENING.center);
    // Its face (local +Z) looks into the room.
    expect(
      new Vector3(0, 0, 1).applyQuaternion(mask.quaternion).distanceTo(new Vector3(1, 0, 0)),
    ).toBeLessThan(1e-9);
    mask.geometry.computeBoundingBox();
    const size = mask.geometry.boundingBox?.getSize(new Vector3());
    expect(size?.x).toBeCloseTo(1.8);
    expect(size?.y).toBeCloseTo(1.3);
    expect(material.colorWrite).toBe(false);
    expect(material.depthWrite).toBe(false);
    expect(material.side).toBe(FrontSide);
    expect(material.stencilWrite).toBe(true);
    expect(material.stencilRef).toBe(BACKDROP.stencilRef);
    expect(material.stencilFunc).toBe(AlwaysStencilFunc);
    expect(material.stencilZPass).toBe(ReplaceStencilOp);
    expect(mask.renderOrder).toBe(BACKDROP.maskOrder);
    expect(mask.castShadow).toBe(false);
  });

  it('draws the panorama last, only where the mask wrote', () => {
    const env = setup();
    const room = new Group();
    const shared = new MeshBasicMaterial({ vertexColors: true });
    const mesh = panorama(0);
    mesh.material = shared;
    const node = nodeWithMesh('Backdrop', mesh);
    room.add(node);
    const view = backdrop(
      { node, behavior: 'backdrop', params: { opening: OPENING }, label: null },
      env.ctx,
    );
    const material = mesh.material as MeshBasicMaterial;
    expect(material).not.toBe(shared);
    expect(shared.stencilWrite).toBe(false);
    expect(material.stencilWrite).toBe(true);
    expect(material.stencilFunc).toBe(EqualStencilFunc);
    expect(material.stencilRef).toBe(BACKDROP.stencilRef);
    expect(material.stencilZPass).toBe(KeepStencilOp);
    expect(mesh.renderOrder).toBe(BACKDROP.panoramaOrder);
    expect(BACKDROP.panoramaOrder).toBeGreaterThan(BACKDROP.maskOrder);
    expect(BACKDROP.maskOrder).toBeGreaterThan(0);

    // The mask sits beside the backdrop, not inside it: the pointer never sees it.
    const mask = room.getObjectByName('BackdropMask');
    expect(mask?.parent).toBe(room);
    expect(node.getObjectByName('BackdropMask')).toBeUndefined();
    expect(view.pointer).toBe('none');

    view.dispose();
    expect(mesh.material).toBe(shared);
    expect(mesh.renderOrder).toBe(0);
    expect(room.getObjectByName('BackdropMask')).toBeUndefined();
  });

  it('masks nothing without an opening', () => {
    const env = setup();
    const mesh = panorama(0);
    const before = mesh.material;
    const node = nodeWithMesh('Backdrop', mesh);
    const view = backdrop({ node, behavior: 'backdrop', params: {}, label: null }, env.ctx);
    expect(mesh.material).toBe(before);
    expect(view.inspect?.()).toMatchObject({ masked: false });
  });
});

describe('backdrop windows', () => {
  it('finds each lit window as one group of vertices', () => {
    const windows = findSkylineWindows(panorama(12));
    expect(windows).toHaveLength(12);
    for (const pane of windows) expect(pane.vertices).toHaveLength(4);
  });

  it('keeps every window lit at rest, and switches a few now and then', () => {
    const env = setup();
    const mesh = panorama(80);
    const node = nodeWithMesh('Backdrop', mesh);
    const view = backdrop({ node, behavior: 'backdrop', params: {}, label: null }, env.ctx);
    const state = () => view.inspect?.() as { windows: number; switching: number; unlit: number };
    expect(state().windows).toBe(80);
    expect(state().switching).toBeGreaterThan(10);
    expect(state().switching).toBeLessThan(50);
    expect(state().unlit).toBe(0);

    let darkest = 0;
    for (let i = 0; i < 120; i++) {
      env.ticker.run(1, 0.5);
      darkest = Math.max(darkest, state().unlit);
      // Never more than a handful at once.
      expect(state().unlit).toBeLessThan(state().switching * 0.7);
    }
    expect(darkest).toBeGreaterThan(0);

    // The vertex colors follow: some window vertex is dark now, and all are lit again at rest.
    const colors = mesh.geometry.getAttribute('color');
    const litRed = (i: number) => colors.getX(i) > 0.9;
    env.reducedMotion.value = true;
    expect(state().unlit).toBe(0);
    for (let i = 4; i < colors.count; i++) expect(litRed(i)).toBe(true);
  });

  it('decides each window’s state from the time alone, one state per period', () => {
    const pane = { period: 8, phase: 3, seed: 7 };
    // The period that holds time zero (until 5 s here) keeps the lit rest look.
    for (const t of [0, 1, 4.99]) expect(windowLitAt(pane, t)).toBe(true);
    const states: boolean[] = [];
    for (let slot = 1; slot <= 200; slot++) {
      const start = slot * pane.period - pane.phase;
      const lit = windowLitAt(pane, start + 0.01);
      expect(windowLitAt(pane, start + pane.period - 0.01)).toBe(lit);
      states.push(lit);
    }
    const off = states.filter((lit) => !lit).length / states.length;
    expect(off).toBeGreaterThan(BACKDROP.twinkle.off * 0.5);
    expect(off).toBeLessThan(BACKDROP.twinkle.off * 1.5);
    // A window that never switches stays lit.
    expect(windowLitAt({ period: 0, phase: 0, seed: 1 }, 99)).toBe(true);
  });
});

describe('backdrop photo', () => {
  const META: BackdropPhotoMeta = {
    radius: 3.8,
    image: { from: -1.2, to: 0.3, bottom: -1, top: 2.5 },
    surface: { from: -1.2, to: 0.3, bottom: -1.5, top: 3.5 },
    files: {
      high: { width: 2048, height: 1500, bytes: 200_000 },
      low: { width: 1024, height: 750, bytes: 50_000 },
    },
  };
  const PHOTO = { url: '/assets/backdrop-high.webp', level: 'high' as const, meta: META };
  /** Lets a resolved (or rejected) load reach the behavior. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  function make(
    options: {
      reducedMotion?: boolean;
      load?: () => Promise<Texture>;
      photo?: typeof PHOTO | null;
      opening?: boolean;
    } = {},
  ) {
    const env = setup({ reducedMotion: options.reducedMotion });
    const texture = new Texture();
    const disposeTexture = vi.spyOn(texture, 'dispose');
    const loadTexture = vi.fn(options.load ?? (() => Promise.resolve(texture)));
    const ctx: BehaviorContext = {
      ...env.ctx,
      backdropPhoto: options.photo === undefined ? PHOTO : options.photo,
      loadTexture,
    };
    const skyline = panorama(40);
    const node = nodeWithMesh('Backdrop', skyline);
    new Group().add(node);
    const params = options.opening === false ? {} : { opening: OPENING };
    const view = backdrop({ node, behavior: 'backdrop', params, label: null }, ctx);
    const state = () =>
      view.inspect?.() as { photo: string; photoOpacity: number; photoLevel: string | null };
    const photo = () => node.getObjectByName('BackdropPhoto') as Mesh | undefined;
    return { ...env, texture, disposeTexture, loadTexture, skyline, node, view, state, photo };
  }

  it('keeps the skyline when there is no photo, or no window to mask it to', async () => {
    for (const options of [{ photo: null }, { opening: false }]) {
      const env = make(options);
      await settle();
      expect(env.loadTexture).not.toHaveBeenCalled();
      expect(env.state().photo).toBe('none');
      expect(env.photo()).toBeUndefined();
      expect(env.skyline.visible).toBe(true);
    }
  });

  it('fades the photo in over the skyline, then hides the skyline', async () => {
    const env = make();
    expect(env.loadTexture).toHaveBeenCalledWith(PHOTO.url);
    expect(env.state()).toMatchObject({ photo: 'loading', photoLevel: 'high' });
    await settle();

    const photo = env.photo();
    expect(photo).toBeDefined();
    if (!photo) return;
    const material = photo.material as MeshBasicMaterial;
    expect(material.map).toBe(env.texture);
    // Masked to the window like the skyline, in the transparent pass before the curtain.
    expect(material.stencilFunc).toBe(EqualStencilFunc);
    expect(material.stencilRef).toBe(BACKDROP.stencilRef);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(photo.renderOrder).toBe(BACKDROP.photoOrder);
    expect(env.state()).toMatchObject({ photo: 'fading', photoOpacity: 0 });
    expect(env.skyline.visible).toBe(true);

    env.ticker.run(BACKDROP.photoFade / 2);
    expect(env.state().photoOpacity).toBeGreaterThan(0.2);
    expect(env.state().photoOpacity).toBeLessThan(0.8);
    env.ticker.run(BACKDROP.photoFade);
    expect(env.state()).toMatchObject({ photo: 'ready', photoOpacity: 1 });
    expect(env.skyline.visible).toBe(false);
    // The hidden skyline's windows stop switching.
    env.ticker.run(60, 0.5);
    expect(env.view.inspect?.()).toMatchObject({ unlit: 0 });
  });

  it('shows the photo at once under reduced motion', async () => {
    const env = make({ reducedMotion: true });
    await settle();
    expect(env.state()).toMatchObject({ photo: 'ready', photoOpacity: 1 });
    expect(env.skyline.visible).toBe(false);
  });

  it('keeps the skyline when the photo fails to load', async () => {
    const env = make({ load: () => Promise.reject(new Error('offline')) });
    await settle();
    expect(env.state().photo).toBe('failed');
    expect(env.photo()).toBeUndefined();
    expect(env.skyline.visible).toBe(true);
  });

  it('cleans up, before or after the photo arrives', async () => {
    let arrive: (texture: Texture) => void = () => {};
    const early = make({ load: () => new Promise((resolve) => (arrive = resolve)) });
    early.view.dispose();
    arrive(early.texture);
    await settle();
    expect(early.photo()).toBeUndefined();
    expect(early.disposeTexture).toHaveBeenCalled();

    const late = make();
    await settle();
    late.ticker.run(BACKDROP.photoFade + 0.1);
    expect(late.skyline.visible).toBe(false);
    late.view.dispose();
    expect(late.photo()).toBeUndefined();
    expect(late.disposeTexture).toHaveBeenCalled();
    expect(late.skyline.visible).toBe(true);
  });
});

// --- Music ----------------------------------------------------------------------------------------

class FakeAudio extends EventTarget {
  preload = '';
  loop = false;
  muted = false;
  src = '';
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  plays = 0;
  private level = 1;

  get volume(): number {
    return this.level;
  }

  set volume(value: number) {
    this.level = value;
    this.dispatchEvent(new Event('volumechange'));
  }

  play(): Promise<void> {
    this.plays += 1;
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }

  removeAttribute(name: string): void {
    if (name === 'src') this.src = '';
  }
}

const TRACK = {
  src: '/music/test.ogg',
  title: 'Quiet Afternoon',
  artist: 'Someone',
  license: 'CC0 1.0',
  sourceUrl: 'https://example.org/track',
};

describe('music feature flag', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is off by default, so the radio stays plain furniture', async () => {
    expect(features.music).toBe(false);
    expect(musicEnabled('')).toBe(false);
    expect(roomFeatures().music).toBe(false);
    const env = setup({ music: roomFeatures().music });
    const radio = toggleMusic(
      { node: new Group(), behavior: 'toggleMusic', params: {}, label: 'Radio' },
      env.ctx,
    );
    expect(radio.pointer).toBe('solid');
    radio.onClick?.({ pointerType: 'mouse' });
    expect(env.callbacks.onMusicToggle).not.toHaveBeenCalled();
    // The app-level toggle is inert too: no player is loaded or shown.
    toggleMusicPlayer();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(document.querySelector('.music-player')).toBeNull();
  });

  it('turns on with ?music in development only', () => {
    expect(import.meta.env.DEV).toBe(true);
    expect(musicEnabled('?music')).toBe(true);
    expect(musicEnabled('?e2e')).toBe(false);
  });
});

describe('music player', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const make = (
    options: { muted?: boolean; reduced?: boolean; track?: typeof TRACK | null } = {},
  ) => {
    const muted = signal(options.muted ?? false);
    const reducedMotion = signal(options.reduced ?? true);
    const audio = new FakeAudio();
    const player = createMusicPlayer({
      track: options.track === undefined ? TRACK : options.track,
      settings: { muted, reducedMotion },
      createAudio: () => audio as unknown as HTMLAudioElement,
    });
    const q = <T extends Element>(name: string) =>
      player.element.querySelector<T>(`.music-player__${name}`) as T;
    return { player, audio, muted, reducedMotion, q };
  };

  it('formats times as m:ss', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65.4)).toBe('1:05');
    expect(formatTime(Number.NaN)).toBe(ui.music.unknownTime);
  });

  it('sets up a lazy, looping audio element and shows the track', () => {
    const { player, audio, q } = make();
    expect(audio.preload).toBe('none');
    expect(audio.loop).toBe(true);
    expect(audio.src).toBe(TRACK.src);
    expect(audio.volume).toBe(MUSIC_PLAYER.volume);
    expect(player.element.hidden).toBe(true);
    expect(player.element.getAttribute('aria-label')).toBe(ui.music.player);
    expect(q('title').textContent).toBe(TRACK.title);
    expect(q('artist').textContent).toBe(TRACK.artist);
    expect(q('license').textContent).toBe(TRACK.license);
    expect(q<HTMLAnchorElement>('source').href).toBe(TRACK.sourceUrl);
    expect(document.body.contains(player.element)).toBe(true);
  });

  it('opens and closes, starting the music on the first open only', async () => {
    const { player, audio } = make();
    player.toggle();
    expect(player.isOpen).toBe(true);
    expect(player.element.hidden).toBe(false);
    expect(player.element.classList.contains('is-open')).toBe(true);
    await Promise.resolve();
    expect(audio.plays).toBe(1);
    expect(player.element.hasAttribute('data-playing')).toBe(true);

    player.toggle();
    expect(player.isOpen).toBe(false);
    // Reduced motion: hidden at once. The music keeps playing.
    expect(player.element.hidden).toBe(true);
    expect(player.isPlaying).toBe(true);

    player.pause();
    player.toggle();
    expect(audio.plays).toBe(1);
    expect(player.isPlaying).toBe(false);
  });

  it('slides out before hiding when motion is allowed', () => {
    vi.useFakeTimers();
    const { player } = make({ reduced: false });
    player.open();
    player.close();
    expect(player.element.classList.contains('is-open')).toBe(false);
    expect(player.element.hidden).toBe(false);
    vi.advanceTimersByTime(MUSIC_PLAYER.slideMs);
    expect(player.element.hidden).toBe(true);
  });

  it('does not start on its own while the site is muted', () => {
    const { player, audio } = make({ muted: true });
    player.open();
    expect(audio.plays).toBe(0);
  });

  it('shares the mute switch with the site setting, both ways', () => {
    const { audio, muted, q } = make();
    const button = q<HTMLButtonElement>('mute');
    expect(audio.muted).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');

    muted.value = true;
    expect(audio.muted).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');

    button.click();
    expect(muted.value).toBe(false);
    expect(audio.muted).toBe(false);

    // Turning the volume up while muted unmutes.
    muted.value = true;
    const volume = q<HTMLInputElement>('volume');
    volume.value = '40';
    volume.dispatchEvent(new Event('input'));
    expect(audio.volume).toBeCloseTo(0.4);
    expect(muted.value).toBe(false);
  });

  it('plays, pauses and seeks from its controls', () => {
    const { player, audio, q } = make();
    const play = q<HTMLButtonElement>('play');
    expect(play.getAttribute('aria-label')).toBe(ui.music.play);
    play.click();
    expect(player.isPlaying).toBe(true);
    expect(play.getAttribute('aria-label')).toBe(ui.music.pause);
    play.click();
    expect(player.isPlaying).toBe(false);

    const position = q<HTMLInputElement>('position');
    expect(position.disabled).toBe(true);
    audio.duration = 200;
    audio.dispatchEvent(new Event('durationchange'));
    expect(position.disabled).toBe(false);
    expect(q('total').textContent).toBe('3:20');
    position.value = String(MUSIC_PLAYER.seekSteps / 2);
    position.dispatchEvent(new Event('input'));
    expect(audio.currentTime).toBe(100);
    expect(position.getAttribute('aria-valuetext')).toBe(ui.music.timeOf('1:40', '3:20'));
  });

  it('closes on Escape and cleans up on dispose', () => {
    const { player, audio } = make();
    player.open();
    player.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(player.isOpen).toBe(false);
    player.dispose();
    expect(document.querySelector('.music-player')).toBeNull();
    expect(audio.src).toBe('');
  });

  it('stays inert without a track', () => {
    const { player, audio, q } = make({ track: null });
    expect(q<HTMLButtonElement>('play').disabled).toBe(true);
    expect(q('title').textContent).toBe(ui.music.noTrack);
    player.open();
    expect(audio.plays).toBe(0);
  });
});
