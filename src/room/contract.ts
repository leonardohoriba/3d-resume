/**
 * The room GLB contract, shared by the build scripts, the tests and the runtime. The full
 * specification, including the Blender mapping, is docs/room-contract.md.
 *
 * Plain data and types only: no three.js and no Node built-ins, so every side can import it.
 */

/** Bumped when a change to the contract needs a runtime change. Stored in `scene.extras`. */
export const ROOM_CONTRACT_VERSION = 1;

/** Every behavior the runtime implements. A node with any other `extras.behavior` is an error. */
export const ROOM_BEHAVIORS = [
  'focusScreen',
  'pressKey',
  'hoverScale',
  'swivel',
  'ledBoard',
  'cloth',
  'toggleMusic',
  'backdrop',
] as const;

export type RoomBehavior = (typeof ROOM_BEHAVIORS)[number];

/** `KeyboardEvent.code` values that have a keycap in the room. */
export const PRESS_KEY_CODES = ['ControlLeft', 'KeyC', 'KeyV'] as const;

export type PressKeyCode = (typeof PRESS_KEY_CODES)[number];

export type LightingMode = 'realtime' | 'baked';

/** Material names in a realtime GLB. A baked GLB may use any names (see the contract doc). */
export const ROOM_MATERIALS = {
  /** Opaque, lit, colored by `COLOR_0`. */
  matte: 'Matte',
  /** Opaque, unlit (`KHR_materials_unlit`), colored by `COLOR_0`: screens, lamp shade, sky. */
  glow: 'Glow',
  /** Translucent, double-sided, colored by `COLOR_0` times the base color alpha: the curtain. */
  sheer: 'Sheer',
} as const;

interface BehaviorBase {
  /** Short English name for tooltips and screen readers. */
  label?: string;
}

/** `extras` of an interactive node, discriminated by `behavior`. */
export type BehaviorExtras =
  | (BehaviorBase & {
      behavior: 'focusScreen';
      /** Display size in meters. The display faces the node's local +Z; UV (0,0) is top-left. */
      width: number;
      height: number;
    })
  | (BehaviorBase & {
      behavior: 'pressKey';
      code: PressKeyCode;
      /** How far the keycap sinks along its local -Y, in meters. */
      travel: number;
    })
  | (BehaviorBase & {
      behavior: 'hoverScale';
      /** Uniform scale at full hover, applied around the node origin (the base center). */
      scale: number;
    })
  | (BehaviorBase & {
      behavior: 'swivel';
      /** Largest swing around the node's local +Y, in radians. */
      maxAngle: number;
    })
  | (BehaviorBase & {
      behavior: 'ledBoard';
      /** Pixel grid the runtime paints onto the panel's 0..1 UVs. */
      columns: number;
      rows: number;
    })
  | (BehaviorBase & {
      behavior: 'cloth';
      /** Grid segments of the cloth mesh. UV v = 0 is the pinned top edge. */
      columns: number;
      rows: number;
    })
  | (BehaviorBase & { behavior: 'toggleMusic' })
  | (BehaviorBase & {
      behavior: 'backdrop';
      /**
       * The window opening the backdrop is seen through, in scene space: center, size (width
       * along the wall, height) and the normal pointing into the room. The runtime can use it to
       * stencil-mask the backdrop so it only shows through the window.
       */
      opening?: { center: Vec3; size: [number, number]; normal: Vec3 };
    });

type Vec3 = [number, number, number];

/** Optional render hints any node may carry next to (or without) a behavior. */
export interface RenderHints {
  /** The node and its descendants cast shadows when the quality tier has a shadow map. */
  castShadow?: boolean;
}

/** `scene.extras` of the room GLB. */
export interface RoomSceneExtras {
  lighting: LightingMode;
  contract: number;
}

/** A camera pose in room units (meters). `fov` is the vertical field of view in degrees. */
export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

/** `src/room/assets/room.meta.json`, written next to the GLB by the room scripts. */
export interface RoomMeta {
  /** Size of room.glb in bytes; the loader measures download progress against it. */
  bytes: number;
  triangles: number;
  materials: number;
  drawCalls: number;
  lighting: LightingMode;
  contract: number;
  /** Suggested default camera pose for the orbit view. */
  camera: CameraPose;
}

/** Limits for the room GLB (CLAUDE.md, "Performance budgets"). */
export const ROOM_BUDGET = {
  /** File size with realtime lighting. */
  bytes: 350 * 1024,
  /** File size once the lighting is baked into textures. */
  bakedBytes: 1.5 * 1024 * 1024,
  triangles: 60_000,
  materials: 4,
  drawCalls: 40,
} as const;

/**
 * A rectangle on the backdrop photo's cylinder: `from`..`to` are angles in radians around the
 * window's vertical axis (0 points out of the window, positive turns toward `normal × up`), and
 * `bottom`..`top` are heights in meters above the floor.
 */
export interface BackdropPlacement {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** The photo files' quality levels, one per quality tier. */
export type BackdropPhotoLevel = 'high' | 'low';

/**
 * `src/room/assets/backdrop.meta.json`, written by `pnpm backdrop` next to the photo files
 * (`backdrop-high.webp`, `backdrop-low.webp`). The runtime builds the photo's surface from it.
 */
export interface BackdropPhotoMeta {
  /** Meters from the window's vertical axis to the surface. */
  radius: number;
  /** Where the image lies on the cylinder. Beyond it, the texture repeats its faded edges. */
  image: BackdropPlacement;
  /** The surface: every part of the cylinder the orbit can see through the window, plus a margin. */
  surface: BackdropPlacement;
  files: Record<BackdropPhotoLevel, { width: number; height: number; bytes: number }>;
}

/** Limits for the backdrop photo files (CLAUDE.md, "Performance budgets"). */
export const BACKDROP_PHOTO_BUDGET: Record<BackdropPhotoLevel, number> = {
  high: 250 * 1024,
  low: 100 * 1024,
};

/** Node names are PascalCase: an uppercase letter, then letters and digits. */
export const NODE_NAME_PATTERN = /^[A-Z][A-Za-z0-9]*$/;

export function isRoomBehavior(value: unknown): value is RoomBehavior {
  return typeof value === 'string' && (ROOM_BEHAVIORS as readonly string[]).includes(value);
}
