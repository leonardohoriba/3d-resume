import type { BufferGeometry } from 'three';
import type { BehaviorExtras } from '../../src/room/contract.ts';
import type { PaletteColor } from './palette.ts';

export type Vec3 = readonly [number, number, number];

/** Which of the room's materials a piece of geometry uses (see `ROOM_MATERIALS`). */
export type MaterialSlot = 'matte' | 'glow' | 'sheer';

/**
 * One geometry with one material. Attributes: `position`, `color` (linear RGB, already baked from
 * the palette) and, only where the runtime maps a texture or a shader onto it, `uv` in glTF
 * convention (origin at the top-left).
 */
export interface Piece {
  material: MaterialSlot;
  geometry: BufferGeometry;
}

/** What a generator returns: pieces in the part's local space, origin at the intended pivot. */
export type Part = Piece[];

/** The Kenney Furniture Kit models vendored in assets-src/vendor/kenney-furniture-kit/. */
export type KitModel =
  | 'books'
  | 'cardboardBoxClosed'
  | 'chairDesk'
  | 'computerMouse'
  | 'computerScreen'
  | 'lampSquareTable'
  | 'plantSmall2'
  | 'plantSmall3'
  | 'pottedPlant'
  | 'radio'
  | 'rugRound';

/**
 * A kit model, recolored. Its geometry is moved so the base center (bounding box center in X and
 * Z, lowest Y) sits at the origin. Kit models face +Z.
 */
export interface KitSource {
  kind: 'kit';
  model: KitModel;
  /** Palette color for every kit material the model uses. A missing entry fails the build. */
  colors: Readonly<Record<string, PaletteColor>>;
  /** Kit materials that become unlit (lamp shades). */
  glow?: readonly string[];
  /** Kit materials to drop, for example a face that a separate node replaces. */
  omit?: readonly string[];
}

/**
 * A flat quad of a kit model (one material), rebuilt as its own centered plane with 0..1 UVs.
 * Give it the same transform as the kit item so it lands on the original face.
 */
export interface KitFaceSource {
  kind: 'kitFace';
  model: KitModel;
  material: string;
  /** Vertical color gradient (top, bottom) for the plane until the runtime textures it. */
  colors: readonly [PaletteColor, PaletteColor];
  /** Offset along the face normal, in meters, so the plane never z-fights the model. */
  lift: number;
}

export interface ProceduralSource {
  kind: 'procedural';
  build: () => Part;
}

/**
 * Fake ambient occlusion baked into vertex colors:
 * - `contact`: darker near the floor and the walls, and inside the manifest's cavities;
 * - `cavity`: only the cavities (the shell does its own wall and floor shading);
 * - `none`: unlit or self-shaded geometry (screens, sky, curtain).
 */
export type Occlusion = 'contact' | 'cavity' | 'none';

export interface RoomItem {
  /**
   * PascalCase and unique. Interactive items keep it as their node name. Static items are merged
   * into `Static*` meshes and the name only shows up in build errors.
   */
  name: string;
  source: KitSource | KitFaceSource | ProceduralSource;
  /** Meters. For interactive items this is the pivot. */
  position: Vec3;
  /** Euler angles in radians, XYZ order. */
  rotation?: Vec3;
  /** Uniform scale, baked into the geometry (interactive nodes keep scale 1). */
  scale?: number;
  /** Present on interactive items: they stay a separate node carrying these extras. */
  interactive?: BehaviorExtras;
  /** Default: `contact`. */
  occlusion?: Occlusion;
  /** Render hint for interactive nodes; static opaque geometry always casts. */
  castShadow?: boolean;
}

/**
 * A soft box that darkens what is inside it, more the deeper a point sits behind its open side.
 * Used for the space under the desk.
 */
export interface Cavity {
  min: Vec3;
  max: Vec3;
  /** The open side: depth is measured from it, along -Z for `+z`. */
  open: '+z';
  /** Darkening at full depth, 0..1. */
  strength: number;
  /** Depth in meters at which the full strength is reached. */
  depth: number;
}
