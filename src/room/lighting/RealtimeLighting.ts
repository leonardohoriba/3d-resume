/**
 * Realtime lighting (v1): a warm sky/ground hemisphere, a little ambient fill, and a low sun
 * coming through the window. On the high tier the sun casts one static shadow map, drawn once
 * after load and then only when `invalidateShadows()` asks (a behavior moved something).
 */

import {
  AmbientLight,
  Box3,
  type ColorRepresentation,
  DirectionalLight,
  HemisphereLight,
  type Mesh,
  type Object3D,
  OrthographicCamera,
  type Scene,
  Vector3,
} from 'three';
import type { LightingMode } from './LightingMode';
import { applyShadowFlags, convertMaterials, toRealtimeMaterial } from './materials';

type Vec3 = [number, number, number];

export interface RealtimeLightingValues {
  hemisphere: { sky: ColorRepresentation; ground: ColorRepresentation; intensity: number };
  ambient: { color: ColorRepresentation; intensity: number };
  sun: { color: ColorRepresentation; intensity: number; position: Vec3; target: Vec3 };
  shadow: { bias: number; radius: number; intensity: number };
}

/** Tuned by eye against the review screenshots. The sun enters through the window (x = 0). */
export const REALTIME_LIGHTING: RealtimeLightingValues = {
  hemisphere: { sky: '#fff6ea', ground: '#e6cfb2', intensity: 1.9 },
  ambient: { color: '#ffffff', intensity: 0.25 },
  sun: { color: '#ffe2bd', intensity: 2.2, position: [-4, 5.5, 2.8], target: [1.4, 0, 1.6] },
  shadow: { bias: -0.0005, radius: 3, intensity: 0.85 },
};

export interface RealtimeLightingOptions {
  shadows: boolean;
  shadowMapSize: number;
  /** Draws the shadow map on the next frame and asks for that frame. */
  requestShadowUpdate: () => void;
  values?: RealtimeLightingValues;
}

export class RealtimeLighting implements LightingMode {
  readonly kind = 'realtime' as const;
  readonly hemisphere: HemisphereLight;
  readonly ambient: AmbientLight;
  readonly sun: DirectionalLight;

  private readonly options: RealtimeLightingOptions;
  private scene: Scene | null = null;

  constructor(options: RealtimeLightingOptions) {
    this.options = options;
    const v = options.values ?? REALTIME_LIGHTING;
    this.hemisphere = new HemisphereLight(
      v.hemisphere.sky,
      v.hemisphere.ground,
      v.hemisphere.intensity,
    );
    this.ambient = new AmbientLight(v.ambient.color, v.ambient.intensity);
    this.sun = new DirectionalLight(v.sun.color, v.sun.intensity);
    this.sun.name = 'Sun';
    this.sun.position.set(...v.sun.position);
    this.sun.target.position.set(...v.sun.target);

    if (options.shadows) {
      this.sun.castShadow = true;
      const shadow = this.sun.shadow;
      shadow.mapSize.set(options.shadowMapSize, options.shadowMapSize);
      shadow.bias = v.shadow.bias;
      shadow.radius = v.shadow.radius;
      shadow.intensity = v.shadow.intensity;
    }
  }

  apply(room: Object3D, scene: Scene): void {
    convertMaterials(room, toRealtimeMaterial);
    if (this.options.shadows) {
      applyShadowFlags(room);
      fitShadowCamera(this.sun, shadowBounds(room));
    }
    scene.add(this.hemisphere, this.ambient, this.sun, this.sun.target);
    this.scene = scene;
    this.invalidateShadows();
  }

  invalidateShadows(): void {
    if (this.options.shadows) this.options.requestShadowUpdate();
  }

  /** Re-aims the shadow camera after the sun moved (the `#debug` panel). */
  refitShadows(room: Object3D): void {
    if (!this.options.shadows) return;
    fitShadowCamera(this.sun, shadowBounds(room));
    this.invalidateShadows();
  }

  dispose(): void {
    this.scene?.remove(this.hemisphere, this.ambient, this.sun, this.sun.target);
    this.sun.shadow.dispose();
    this.scene = null;
  }
}

/** The box around every mesh that casts or receives shadows: the room, not the outside view. */
export function shadowBounds(room: Object3D): Box3 {
  const box = new Box3();
  room.updateWorldMatrix(true, true);
  room.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh && (mesh.castShadow || mesh.receiveShadow)) box.expandByObject(mesh);
  });
  return box;
}

/** Fits the sun's orthographic shadow camera tightly around `box`, as seen from the sun. */
export function fitShadowCamera(sun: DirectionalLight, box: Box3): void {
  if (box.isEmpty()) return;
  const view = new OrthographicCamera();
  view.position.copy(sun.position);
  view.lookAt(sun.target.position);
  view.updateMatrixWorld(true);

  const min = new Vector3(
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  );
  const max = new Vector3(
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  );
  const corner = new Vector3();
  for (let i = 0; i < 8; i++) {
    corner
      .set(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z,
      )
      .applyMatrix4(view.matrixWorldInverse);
    min.min(corner);
    max.max(corner);
  }

  const margin = 0.1;
  const camera = sun.shadow.camera;
  camera.left = min.x - margin;
  camera.right = max.x + margin;
  camera.bottom = min.y - margin;
  camera.top = max.y + margin;
  // The camera looks down -Z, so depth runs from -max.z (nearest) to -min.z (farthest).
  camera.near = Math.max(0.01, -max.z - margin);
  camera.far = -min.z + margin;
  camera.updateProjectionMatrix();
}
