/**
 * The room, item by item. `pnpm room:build` turns this list into src/room/assets/room.glb.
 *
 * Coordinates are meters. The corner is the origin: the window wall is the plane x = 0, the desk
 * wall the plane z = 0 and the floor y = 0. The room extends toward +X and +Z (about 4 x 4 m, walls
 * 2.8 m high). Kit models face +Z, so anything standing against the desk wall needs no rotation.
 *
 * To swap an item: change its source (a kit model or a generator), keep its name if it is
 * interactive, run `pnpm room:build`, and check the preview. A new item that reuses an existing
 * behavior needs no runtime code.
 */
import { defaultCamera } from './camera.ts';
import { backdrop } from './generators/backdrop.ts';
import { bookRow } from './generators/bookRow.ts';
import { curtain } from './generators/curtain.ts';
import { type DeskOptions, desk, deskCavities, deskLayout } from './generators/desk.ts';
import { type HutchOptions, hutch, hutchLayout } from './generators/hutch.ts';
import { keyboard } from './generators/keyboard.ts';
import { cable, ledBoard } from './generators/ledBoard.ts';
import { mousepad } from './generators/mousepad.ts';
import { mug } from './generators/mug.ts';
import { pcTower } from './generators/pcTower.ts';
import { bone, petBed } from './generators/petBed.ts';
import { pictureFrame } from './generators/pictureFrame.ts';
import { shell, type WindowOpening } from './generators/shell.ts';
import { toyBlock } from './generators/toyBlock.ts';
import type { Cavity, RoomItem, Vec3 } from './types.ts';

export { defaultCamera };

const ROOM = { width: 4, depth: 4, height: 2.8, wallThickness: 0.14 } as const;

const WINDOW: WindowOpening = { zMin: 0.65, zMax: 2.45, yMin: 0.95, yMax: 2.25 };

const DESK: DeskOptions = { width: 1.5, depth: 0.66, height: 0.76, pedestal: 0.58, trayPull: 0.2 };
const DESK_AT: Vec3 = [1.5, 0, 0];
const deskSpots = deskLayout(DESK);

const HUTCH: HutchOptions = {
  width: DESK.width,
  depth: 0.28,
  height: 0.95,
  tower: 0.3,
  leftShelves: [0.24, 0.46],
  rightShelves: [0.36],
  topShelf: 0.66,
};
const HUTCH_AT: Vec3 = [DESK_AT[0], DESK.height, 0];
const shelves = hutchLayout(HUTCH);

/** Rounds to the millimeter, so values written into extras stay readable. */
const mm = (value: number): number => Math.round(value * 1000) / 1000;

/** Adds two vectors (placement relative to a parent that is not rotated). */
const at = (base: Vec3, offset: Vec3): Vec3 => [
  base[0] + offset[0],
  base[1] + offset[1],
  base[2] + offset[2],
];

/** On the desk top, at (x, z) in room coordinates. */
const onDesk = (x: number, z: number): Vec3 => [x, DESK.height, z];
/** On a hutch shelf: `shelf` is a hutch-space point from `hutchLayout`. */
const onShelf = (shelf: Vec3 | undefined, dx = 0, dz = 0): Vec3 =>
  at(HUTCH_AT, [(shelf?.[0] ?? 0) + dx, shelf?.[1] ?? 0, (shelf?.[2] ?? 0) + dz]);
const onTopShelf = (x: number, dz = 0): Vec3 => [
  x,
  HUTCH_AT[1] + HUTCH.topShelf,
  HUTCH.depth / 2 + dz,
];

const tray = at(DESK_AT, deskSpots.tray);

/** Fake-AO boxes: the knee space and the compartment under the drawer. */
export const roomCavities: Cavity[] = deskCavities(DESK, DESK_AT);

// --- Shell, outside view and window dressing ----------------------------------------------------

const shellItems: RoomItem[] = [
  {
    name: 'Shell',
    source: {
      kind: 'procedural',
      build: () =>
        shell({
          ...ROOM,
          window: WINDOW,
          plankWidth: 0.2,
          plankSplits: [0.75, 0.78, 1.64, 1.67, 2.25],
          seed: 7,
        }),
    },
    position: [0, 0, 0],
    occlusion: 'cavity',
  },
  {
    name: 'Backdrop',
    source: {
      kind: 'procedural',
      build: () => backdrop({ radius: 4.2, from: -1.4, to: 0.75, bottom: -2.5, top: 5, seed: 11 }),
    },
    position: [0, 0, (WINDOW.zMin + WINDOW.zMax) / 2],
    occlusion: 'none',
    interactive: {
      behavior: 'backdrop',
      opening: {
        center: [0, mm((WINDOW.yMin + WINDOW.yMax) / 2), mm((WINDOW.zMin + WINDOW.zMax) / 2)],
        size: [mm(WINDOW.zMax - WINDOW.zMin), mm(WINDOW.yMax - WINDOW.yMin)],
        normal: [1, 0, 0],
      },
    },
  },
  {
    name: 'Curtain',
    source: {
      kind: 'procedural',
      build: () =>
        curtain({
          width: 0.8,
          height: 1.42,
          columns: 24,
          rows: 24,
          pleats: 4.5,
          depthTop: 0.02,
          depthHem: 0.045,
        }),
    },
    // Hangs from the rod on the corner side of the window, pleats toward the room.
    position: [0.09, WINDOW.yMax + 0.14, WINDOW.zMin + 0.12],
    rotation: [0, Math.PI / 2, 0],
    occlusion: 'none',
    interactive: { behavior: 'cloth', label: 'Curtain', columns: 24, rows: 24 },
  },
];

// --- Desk, hutch and what is on them ------------------------------------------------------------

const MONITOR = { position: onDesk(1.48, 0.19), scale: 1.45 } as const;
const kb = keyboard();
const KEYBOARD_AT: Vec3 = [tray[0] - 0.1, tray[1], tray[2] + 0.07];

const deskItems: RoomItem[] = [
  { name: 'Desk', source: { kind: 'procedural', build: () => desk(DESK) }, position: DESK_AT },
  { name: 'Hutch', source: { kind: 'procedural', build: () => hutch(HUTCH) }, position: HUTCH_AT },
  {
    name: 'Monitor',
    source: {
      kind: 'kit',
      model: 'computerScreen',
      colors: { metalDark: 'charcoal' },
      omit: ['metal'],
    },
    ...MONITOR,
  },
  {
    name: 'Screen',
    source: {
      kind: 'kitFace',
      model: 'computerScreen',
      material: 'metal',
      colors: ['screenTop', 'screenBottom'],
      lift: 0.0015,
    },
    ...MONITOR,
    occlusion: 'none',
    interactive: { behavior: 'focusScreen', label: 'Computer', width: 0.5496, height: 0.3381 },
  },
  { name: 'Keyboard', source: { kind: 'procedural', build: () => kb.body }, position: KEYBOARD_AT },
  ...kb.keycaps.map(
    (key): RoomItem => ({
      name: key.code === 'ControlLeft' ? 'KeyControlLeft' : key.code,
      source: { kind: 'procedural', build: () => key.part },
      position: at(KEYBOARD_AT, key.at),
      interactive: { behavior: 'pressKey', label: key.label, code: key.code, travel: 0.0035 },
      castShadow: true,
    }),
  ),
  {
    name: 'Mousepad',
    source: { kind: 'procedural', build: () => mousepad() },
    position: [tray[0] + 0.24, tray[1], tray[2] + 0.06],
  },
  {
    name: 'Mouse',
    source: { kind: 'kit', model: 'computerMouse', colors: { metalDark: 'paper' } },
    position: [tray[0] + 0.25, tray[1] + 0.0036, tray[2] + 0.07],
    rotation: [0, -0.15, 0],
    scale: 1.25,
  },
  {
    name: 'Mug',
    source: { kind: 'procedural', build: () => mug() },
    position: onDesk(1.86, 0.44),
    rotation: [0, 0.5, 0],
    interactive: { behavior: 'hoverScale', label: 'Mug', scale: 1.12 },
    castShadow: true,
  },
  {
    name: 'DeskBooks',
    source: {
      kind: 'kit',
      model: 'books',
      colors: { carpetDarker: 'plum', carpetWhite: 'paper', plant: 'sage', metal: 'cornflower' },
    },
    position: onDesk(1.14, 0.43),
    rotation: [0, 0.35, 0],
    scale: 1.3,
  },
  // Left tower: books lying down, books standing, a succulent on top.
  {
    name: 'TowerBooks',
    source: {
      kind: 'kit',
      model: 'books',
      colors: { carpetDarker: 'terracotta', carpetWhite: 'cream', plant: 'mustard', metal: 'sage' },
    },
    position: onShelf(shelves.left[0], 0, -0.01),
    scale: 1.2,
  },
  {
    name: 'TowerBookRow',
    source: { kind: 'procedural', build: () => bookRow(5, 3, 0.19) },
    position: onShelf(shelves.left[1], 0, -0.01),
  },
  {
    name: 'Succulent',
    source: { kind: 'kit', model: 'plantSmall3', colors: { wood: 'cream', plant: 'leaf' } },
    position: onShelf(shelves.left[2]),
    scale: 1.3,
    interactive: { behavior: 'hoverScale', label: 'Succulent', scale: 1.15 },
    castShadow: true,
  },
  // Right tower: the radio at the bottom, the lamp above it.
  {
    name: 'Radio',
    source: {
      kind: 'kit',
      model: 'radio',
      colors: { wood: 'mustard', metalMedium: 'charcoal', metal: 'cream' },
    },
    position: onShelf(shelves.right[0], 0, 0.005),
    scale: 0.78,
    interactive: { behavior: 'toggleMusic', label: 'Radio' },
    castShadow: true,
  },
  {
    name: 'Lamp',
    source: {
      kind: 'kit',
      model: 'lampSquareTable',
      colors: { lamp: 'lampGlow', metal: 'brass' },
      glow: ['lamp'],
    },
    position: onShelf(shelves.right[1], 0.02),
    scale: 0.9,
  },
  // Top shelf: toy blocks, a few books, another small plant.
  {
    name: 'ToyBlock1',
    source: { kind: 'procedural', build: () => toyBlock('terracotta') },
    position: onTopShelf(0.86, 0.02),
    rotation: [0, 0.2, 0],
    interactive: { behavior: 'hoverScale', label: 'Toy block', scale: 1.2 },
    castShadow: true,
  },
  {
    name: 'ToyBlock2',
    source: { kind: 'procedural', build: () => toyBlock('cornflower') },
    position: onTopShelf(0.93, 0.03),
    rotation: [0, -0.15, 0],
    interactive: { behavior: 'hoverScale', label: 'Toy block', scale: 1.2 },
    castShadow: true,
  },
  {
    name: 'ToyBlock3',
    source: { kind: 'procedural', build: () => toyBlock('mustard') },
    // Stacked on the other two.
    position: at(onTopShelf(0.895, 0.025), [0, 0.058, 0]),
    rotation: [0, 0.6, 0],
    interactive: { behavior: 'hoverScale', label: 'Toy block', scale: 1.2 },
    castShadow: true,
  },
  {
    name: 'ShelfBookRow',
    source: { kind: 'procedural', build: () => bookRow(4, 9, 0.2) },
    position: onTopShelf(1.62, -0.01),
  },
  {
    name: 'ShelfPlant',
    source: {
      kind: 'kit',
      model: 'plantSmall2',
      colors: { wood: 'terracotta', plant: 'leafDeep' },
    },
    position: onTopShelf(2.1),
    scale: 1.4,
    interactive: { behavior: 'hoverScale', label: 'Plant', scale: 1.15 },
    castShadow: true,
  },
];

// --- Under the desk -----------------------------------------------------------------------------

const compartment = deskSpots.compartment;
const underDeskItems: RoomItem[] = [
  {
    name: 'PetBed',
    source: { kind: 'procedural', build: () => petBed(0.3) },
    position: [1.2, 0, 0.4],
  },
  {
    name: 'ChewBone',
    source: { kind: 'procedural', build: () => bone() },
    position: [1.27, 0.06, 0.47],
    rotation: [0, 0.7, 0],
  },
  {
    name: 'PcTower',
    source: { kind: 'procedural', build: () => pcTower() },
    position: at(DESK_AT, [compartment.min[0] + 0.13, compartment.min[1], 0.4]),
  },
  {
    name: 'BoxLarge',
    source: {
      kind: 'kit',
      model: 'cardboardBoxClosed',
      colors: { wood: 'cardboard', woodDark: 'cardboardShade' },
    },
    position: at(DESK_AT, [compartment.max[0] - 0.13, compartment.min[1], 0.42]),
    rotation: [0, -0.12, 0],
  },
  {
    name: 'BoxSmall',
    source: {
      kind: 'kit',
      model: 'cardboardBoxClosed',
      colors: { wood: 'cardboard', woodDark: 'cardboardShade' },
    },
    position: at(DESK_AT, [compartment.max[0] - 0.12, compartment.min[1] + 0.281, 0.43]),
    rotation: [0, 0.2, 0],
    scale: 0.72,
  },
];

// --- Around the room ------------------------------------------------------------------------------

const LED_AT: Vec3 = [0.32, 1.5, 0];
const led = ledBoard();

const aroundItems: RoomItem[] = [
  {
    name: 'Rug',
    source: {
      kind: 'kit',
      model: 'rugRound',
      colors: { carpet: 'sage', carpetDarker: 'cream' },
    },
    position: [1.2, 0.001, 1.45],
    scale: 1.55,
  },
  {
    name: 'Chair',
    source: {
      kind: 'kit',
      model: 'chairDesk',
      colors: { carpet: 'graphite', metalMedium: 'charcoal' },
    },
    position: [1.0, 0, 1.28],
    // The model faces +Z. At rest it faces the desk, between the keyboard (yaw π - 0.19) and the
    // monitor (π - 0.42); the swivel sways ±maxAngle around that, so it never turns toward the
    // room's corner (π + 0.66) or the window wall (π + 1.57).
    rotation: [0, Math.PI - 0.25, 0],
    scale: 1.62,
    interactive: { behavior: 'swivel', label: 'Chair', maxAngle: 0.22 },
    castShadow: true,
  },
  {
    name: 'FloorPlant',
    source: {
      kind: 'kit',
      model: 'pottedPlant',
      colors: { wood: 'terracotta', woodDark: 'rust', plant: 'leaf' },
    },
    position: [2.62, 0, 0.3],
    scale: 1.6,
    interactive: { behavior: 'hoverScale', label: 'Plant', scale: 1.06 },
    castShadow: true,
  },
  { name: 'LedFrame', source: { kind: 'procedural', build: () => led.frame }, position: LED_AT },
  {
    name: 'LedScreen',
    source: { kind: 'procedural', build: () => led.screen },
    position: at(LED_AT, led.screenAt),
    occlusion: 'none',
    interactive: { behavior: 'ledBoard', label: 'LED board', columns: 16, rows: 16 },
  },
  {
    name: 'LedCable',
    source: {
      kind: 'procedural',
      build: () =>
        cable([
          [LED_AT[0], LED_AT[1] - 0.17, 0.012],
          [LED_AT[0] + 0.015, LED_AT[1] - 0.34, 0.012],
          [LED_AT[0] + 0.12, LED_AT[1] - 0.55, 0.012],
          [0.76, DESK.height + 0.05, 0.012],
        ]),
    },
    position: [0, 0, 0],
  },
  {
    name: 'PrintHills',
    source: { kind: 'procedural', build: () => pictureFrame(0.36, 0.46, 'hills') },
    position: [2.56, 1.74, 0],
  },
  {
    name: 'PrintShapes',
    source: { kind: 'procedural', build: () => pictureFrame(0.32, 0.4, 'shapes') },
    position: [0, 1.6, 3.0],
    rotation: [0, Math.PI / 2, 0],
  },
];

export const roomItems: RoomItem[] = [
  ...shellItems,
  ...deskItems,
  ...underDeskItems,
  ...aroundItems,
];
