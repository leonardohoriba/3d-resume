/**
 * `backdrop`: the view out of the window, a curved panorama a few meters behind the window wall.
 *
 * Masking. From a high or far camera the panorama would show beside the cut-away room, so it is
 * drawn only through the window opening (`opening` in the node's extras), with the stencil
 * buffer:
 *
 * 1. the room's opaque geometry draws first (render order 0);
 * 2. an invisible quad over the opening (no color, no depth) writes `stencilRef` wherever the
 *    opening is visible, from inside the room only (it is one-sided, facing the room);
 * 3. the panorama draws last among opaque objects, and only where the stencil holds
 *    `stencilRef`. Where the window frame or the sashes stand in front, the depth test still
 *    hides it as usual.
 *
 * The renderer must have a stencil buffer (`RendererSystem` asks for one); without it the panorama
 * simply shows everywhere, as before. Without an `opening`, nothing is masked.
 *
 * Life. A few lit windows in the skyline switch off and on now and then, as ambient motion: at
 * rest (and under reduced motion) every window keeps its lit color from the GLB.
 *
 * Photo. When `pnpm backdrop` has made a photo (`ctx.backdropPhoto`), it is fetched once the room
 * is up and laid on a curved surface just in front of the skyline (./backdropPhoto.ts), masked to
 * the window like the rest. It fades in over `photoFade` seconds (at once under reduced motion),
 * then the skyline is hidden and its windows stop switching. It draws in the transparent pass
 * with render order -1, before the sheer curtain, which still shows over it. If it fails to
 * load, the skyline stays.
 */

import {
  AlwaysStencilFunc,
  type BufferAttribute,
  type BufferGeometry,
  Color,
  EqualStencilFunc,
  FrontSide,
  type InterleavedBufferAttribute,
  KeepStencilOp,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  ReplaceStencilOp,
  Vector3,
} from 'three';
import { createPhotoMaterial, createPhotoSurface } from './backdropPhoto';
import type { BehaviorFactory, BehaviorParams } from './types';

export type BackdropOpening = NonNullable<BehaviorParams<'backdrop'>['opening']>;

export const BACKDROP = {
  /** The stencil value that means "seen through the window". */
  stencilRef: 1,
  /** Render order: after the room (0), the mask, then the panorama. */
  maskOrder: 10,
  panoramaOrder: 11,
  /**
   * The photo's render order. It is transparent, so it draws after every opaque object (the mask
   * included) whatever its order; -1 puts it before the other transparent objects (the curtain).
   */
  photoOrder: -1,
  /** Seconds the photo takes to fade in over the skyline. */
  photoFade: 0.8,
  /** Columns of the photo's curved surface. */
  photoSegments: 40,
  /** The mask overlaps the wall around the opening by this much (meters): no seam at the edges. */
  margin: 0.01,
  /** Lit skyline windows, in linear RGB (the palette's `cityWindow`). */
  windowColor: new Color(1, 0.871, 0.539),
  /** How close a vertex color must be to `windowColor` to count as a window. */
  windowTolerance: 0.03,
  /** An unlit window: dark glass, in linear RGB. */
  unlitColor: new Color(0.16, 0.2, 0.29),
  twinkle: {
    /** Share of the windows that ever switch; the others stay lit. */
    active: 0.35,
    /** For a switching window, the chance it is off in any one period. */
    off: 0.3,
    /** Seconds a window keeps its state, between these bounds (each window has its own). */
    minPeriod: 6,
    maxPeriod: 15,
  },
} as const;

const Z = new Vector3(0, 0, 1);

/**
 * The invisible quad over the window opening. It writes `stencilRef` where it is visible, facing
 * into the room, and draws nothing else.
 */
export function createWindowMask(opening: BackdropOpening, margin: number = BACKDROP.margin): Mesh {
  const [width, height] = opening.size;
  const geometry = new PlaneGeometry(width + margin * 2, height + margin * 2);
  const material = new MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    side: FrontSide,
    stencilWrite: true,
    stencilRef: BACKDROP.stencilRef,
    stencilFunc: AlwaysStencilFunc,
    stencilZPass: ReplaceStencilOp,
    stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp,
  });
  material.name = 'BackdropMask';
  const mask = new Mesh(geometry, material);
  mask.name = 'BackdropMask';
  mask.position.set(...opening.center);
  const normal = new Vector3(...opening.normal).normalize();
  mask.quaternion.copy(new Quaternion().setFromUnitVectors(Z, normal));
  mask.renderOrder = BACKDROP.maskOrder;
  mask.castShadow = false;
  mask.receiveShadow = false;
  return mask;
}

/** Makes a panorama material draw only where the window mask wrote the stencil. */
export function maskedMaterial(material: Material): Material {
  material.stencilWrite = true;
  material.stencilRef = BACKDROP.stencilRef;
  material.stencilFunc = EqualStencilFunc;
  material.stencilFail = KeepStencilOp;
  material.stencilZFail = KeepStencilOp;
  material.stencilZPass = KeepStencilOp;
  return material;
}

// --- Twinkling windows --------------------------------------------------------------------------

type ColorAttribute = BufferAttribute | InterleavedBufferAttribute;

interface SkylineWindow {
  attribute: ColorAttribute;
  vertices: number[];
  lit: boolean;
  /** Seconds it keeps a state, and where its first period starts. Zero period: never switches. */
  period: number;
  phase: number;
  seed: number;
}

/** A small deterministic hash to [0, 1): the same window always behaves the same. */
export function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be59b, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Whether a skyline window (its period, phase and seed) is lit at `time`. */
export function windowLitAt(
  pane: Pick<SkylineWindow, 'period' | 'phase' | 'seed'>,
  time: number,
): boolean {
  if (pane.period <= 0) return true;
  const slot = Math.floor((time + pane.phase) / pane.period);
  // The period that holds time zero keeps the GLB's look: the rest pose.
  if (slot <= 0) return true;
  return hash01(pane.seed, slot) >= BACKDROP.twinkle.off;
}

const close = (a: number, b: number): boolean => Math.abs(a - b) <= BACKDROP.windowTolerance;

/** Finds the lit windows of a mesh: groups of window-colored vertices joined by triangles. */
export function findSkylineWindows(mesh: Mesh, firstSeed = 0): SkylineWindow[] {
  const geometry = mesh.geometry;
  const attribute = geometry.getAttribute('color') as ColorAttribute | undefined;
  if (!attribute) return [];
  const target = BACKDROP.windowColor;
  const isWindow: boolean[] = [];
  for (let i = 0; i < attribute.count; i++) {
    isWindow.push(
      close(attribute.getX(i), target.r) &&
        close(attribute.getY(i), target.g) &&
        close(attribute.getZ(i), target.b),
    );
  }

  // Union-find over the triangles whose corners are all window-colored.
  const parent = isWindow.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root] ?? root;
    parent[i] = root;
    return root;
  };
  const index = geometry.getIndex();
  const triangles = index ? index.count / 3 : attribute.count / 3;
  const corner = (t: number, k: number): number => (index ? index.getX(t * 3 + k) : t * 3 + k);
  for (let t = 0; t < triangles; t++) {
    const [a, b, c] = [corner(t, 0), corner(t, 1), corner(t, 2)];
    if (!isWindow[a] || !isWindow[b] || !isWindow[c]) continue;
    parent[find(b)] = find(a);
    parent[find(c)] = find(a);
  }

  const groups = new Map<number, number[]>();
  isWindow.forEach((lit, i) => {
    if (!lit) return;
    const root = find(i);
    const group = groups.get(root) ?? [];
    group.push(i);
    groups.set(root, group);
  });

  const { active, minPeriod, maxPeriod } = BACKDROP.twinkle;
  return [...groups.values()].map((vertices, i) => {
    const seed = firstSeed + i;
    const switches = hash01(seed, 101) < active;
    const period = switches ? minPeriod + (maxPeriod - minPeriod) * hash01(seed, 202) : 0;
    return { attribute, vertices, lit: true, period, phase: period * hash01(seed, 303), seed };
  });
}

function paintWindow(pane: SkylineWindow, lit: boolean): void {
  const color = lit ? BACKDROP.windowColor : BACKDROP.unlitColor;
  for (const vertex of pane.vertices) {
    pane.attribute.setXYZ(vertex, color.r, color.g, color.b);
  }
  pane.attribute.needsUpdate = true;
  pane.lit = lit;
}

// --- Behavior -----------------------------------------------------------------------------------

/** Where the photo is: none built (or no window), loading, fading in, shown, or failed. */
export type PhotoStatus = 'none' | 'loading' | 'fading' | 'ready' | 'failed';

export const backdrop: BehaviorFactory<'backdrop'> = ({ node, params, label }, ctx) => {
  const meshes: Mesh[] = [];
  node.traverse((object) => {
    if ((object as Mesh).isMesh) meshes.push(object as Mesh);
  });

  // The panorama: its own material (Glow is shared with the screens), masked, drawn last.
  const restore: Array<[Mesh, Material | Material[], number]> = [];
  const masked: Material[] = [];
  let mask: Mesh | null = null;
  let maskParent: Object3D | null = null;
  if (params.opening) {
    for (const mesh of meshes) {
      if (Array.isArray(mesh.material)) continue;
      const material = maskedMaterial(mesh.material.clone());
      masked.push(material);
      restore.push([mesh, mesh.material, mesh.renderOrder]);
      mesh.material = material;
      mesh.renderOrder = BACKDROP.panoramaOrder;
    }
    // The opening is in scene space; the mask sits next to the backdrop, outside its subtree,
    // so the pointer and the backdrop's own traversals never see it.
    mask = createWindowMask(params.opening);
    maskParent = node.parent ?? node;
    mask.updateMatrixWorld(true);
    maskParent.updateWorldMatrix(true, false);
    maskParent.attach(mask);
  }

  const windows = meshes.flatMap((mesh, i) => findSkylineWindows(mesh, i * 10_000));
  const switching = windows.filter((pane) => pane.period > 0);

  const pose = (time: number): void => {
    for (const pane of switching) {
      const lit = windowLitAt(pane, time);
      if (lit !== pane.lit) paintWindow(pane, lit);
    }
  };
  const stopTwinkle = ctx.ambient.add({
    update: (_delta, time) => pose(time),
    rest: () => pose(0),
  });

  // --- The photo (optional) ---------------------------------------------------------------------
  let photoStatus: PhotoStatus = 'none';
  let photo: Mesh<BufferGeometry, MeshBasicMaterial> | null = null;
  let stopFade: (() => void) | null = null;
  let disposed = false;
  const shown = meshes.map((mesh) => mesh.visible);

  const finishPhoto = (material: MeshBasicMaterial): void => {
    material.opacity = 1;
    photoStatus = 'ready';
    // The photo now covers the whole view: the skyline under it no longer needs drawing.
    for (const mesh of meshes) mesh.visible = false;
    stopTwinkle();
    ctx.ticker.requestFrame();
  };

  const asset = params.opening ? ctx.backdropPhoto : null;
  if (asset && params.opening) {
    const opening = params.opening;
    photoStatus = 'loading';
    ctx.loadTexture(asset.url).then(
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        const material = maskedMaterial(createPhotoMaterial(texture)) as MeshBasicMaterial;
        const mesh = new Mesh(
          createPhotoSurface(opening, asset.meta, BACKDROP.photoSegments),
          material,
        );
        mesh.name = 'BackdropPhoto';
        mesh.renderOrder = BACKDROP.photoOrder;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        // Built in scene space: keep it there under the backdrop node, so traversals of the
        // backdrop (the test hook's gap check, disposal) see it.
        node.attach(mesh);
        photo = mesh;

        if (!ctx.ambient.allowed) {
          finishPhoto(material);
          return;
        }
        photoStatus = 'fading';
        let elapsed = 0;
        stopFade = ctx.ticker.add((delta) => {
          elapsed += delta;
          const t = Math.min(elapsed / BACKDROP.photoFade, 1);
          material.opacity = t * t * (3 - 2 * t);
          if (t < 1) return true;
          stopFade = null;
          finishPhoto(material);
          return false;
        });
        ctx.ticker.requestFrame();
      },
      (error: unknown) => {
        if (disposed) return;
        photoStatus = 'failed';
        if (import.meta.env.DEV) {
          console.warn(
            '[room] The backdrop photo did not load; the window keeps the skyline.',
            error,
          );
        }
      },
    );
  }

  return {
    behavior: 'backdrop',
    node,
    label,
    // The view never stops the pointer's ray.
    pointer: 'none',
    inspect: () => ({
      masked: mask !== null,
      stencilRef: BACKDROP.stencilRef,
      windows: windows.length,
      switching: switching.length,
      unlit: windows.filter((pane) => !pane.lit).length,
      photo: photoStatus,
      photoLevel: asset?.level ?? null,
      photoOpacity: photo?.material.opacity ?? 0,
    }),
    dispose() {
      disposed = true;
      stopFade?.();
      if (photo) {
        node.remove(photo);
        photo.geometry.dispose();
        photo.material.map?.dispose();
        photo.material.dispose();
        photo = null;
      }
      meshes.forEach((mesh, i) => {
        mesh.visible = shown[i] ?? true;
      });
      // Stopping the ambient animation puts every window back to lit.
      stopTwinkle();
      for (const [mesh, material, order] of restore) {
        mesh.material = material;
        mesh.renderOrder = order;
      }
      for (const material of masked) material.dispose();
      if (mask) {
        maskParent?.remove(mask);
        mask.geometry.dispose();
        (mask.material as Material).dispose();
      }
    },
  };
};
