import {
  Box3,
  BufferGeometry,
  DoubleSide,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  Scene,
  Texture,
  Vector3,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { qualityProfile } from '../../src/room/core/quality';
import {
  BakedLighting,
  createLighting,
  REALTIME_LIGHTING,
  RealtimeLighting,
  readLightingKind,
} from '../../src/room/lighting';
import {
  applyShadowFlags,
  convertMaterials,
  toBakedMaterial,
  toRealtimeMaterial,
} from '../../src/room/lighting/materials';
import { fitShadowCamera } from '../../src/room/lighting/RealtimeLighting';

// Synthetic stand-ins for what GLTFLoader builds from the room GLB's three materials.
function matte(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, flatShading: true });
  m.name = 'Matte';
  return m;
}
function glow(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ vertexColors: true });
  m.name = 'Glow';
  return m;
}
function sheer(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    side: DoubleSide,
    depthWrite: false,
  });
  m.name = 'Sheer';
  return m;
}

function mesh(name: string, material: Material | Material[]): Mesh {
  const m = new Mesh(new BufferGeometry(), material);
  m.name = name;
  return m;
}

/** An interactive node with its mesh on a `<Name>Mesh` child, as the built GLB has them. */
function interactive(name: string, extras: Record<string, unknown>, material: Material): Object3D {
  const node = new Object3D();
  node.name = name;
  node.userData = { ...extras };
  node.add(mesh(`${name}Mesh`, material));
  return node;
}

function meshNamed(root: Object3D, name: string): Mesh {
  const found = root.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`No mesh named ${name}`);
  return found;
}

describe('toRealtimeMaterial', () => {
  it('turns Matte into a flat-shaded Lambert colored by the vertex colors', () => {
    const out = toRealtimeMaterial(matte());
    expect(out).toBeInstanceOf(MeshLambertMaterial);
    const lambert = out as MeshLambertMaterial;
    expect(lambert.vertexColors).toBe(true);
    expect(lambert.flatShading).toBe(true);
    expect(lambert.name).toBe('Matte');
    expect(lambert.transparent).toBe(false);
  });

  it('keeps Glow unlit and keeps its map', () => {
    const source = glow();
    source.map = new Texture();
    const out = toRealtimeMaterial(source);
    expect(out).toBeInstanceOf(MeshBasicMaterial);
    expect((out as MeshBasicMaterial).vertexColors).toBe(true);
    expect((out as MeshBasicMaterial).map).toBe(source.map);
    expect(out.name).toBe('Glow');
  });

  it('keeps Sheer translucent and double-sided', () => {
    const out = toRealtimeMaterial(sheer());
    expect(out).toBeInstanceOf(MeshLambertMaterial);
    expect(out.transparent).toBe(true);
    expect(out.opacity).toBeCloseTo(0.72);
    expect(out.side).toBe(DoubleSide);
    expect(out.depthWrite).toBe(false);
    expect(out.vertexColors).toBe(true);
  });

  it('copies the base color', () => {
    const source = matte();
    source.color.setRGB(0.5, 0.25, 0.125);
    const out = toRealtimeMaterial(source) as MeshLambertMaterial;
    expect(out.color.toArray()).toEqual([0.5, 0.25, 0.125]);
  });
});

describe('toBakedMaterial', () => {
  it('makes every material unlit, keeping the map and the vertex colors', () => {
    const source = matte();
    source.map = new Texture();
    const out = toBakedMaterial(source);
    expect(out).toBeInstanceOf(MeshBasicMaterial);
    expect((out as MeshBasicMaterial).map).toBe(source.map);
    expect(out.vertexColors).toBe(true);
  });

  it('does not turn vertex colors on for a mesh without them', () => {
    const source = new MeshStandardMaterial();
    expect(toBakedMaterial(source).vertexColors).toBe(false);
  });
});

describe('convertMaterials', () => {
  it('keeps shared materials shared and disposes the originals', () => {
    const shared = matte();
    const onDispose = vi.fn();
    shared.addEventListener('dispose', onDispose);
    const root = new Group();
    root.add(mesh('A', shared), mesh('B', shared), mesh('C', glow()));

    convertMaterials(root, toRealtimeMaterial);

    const a = meshNamed(root, 'A').material;
    const b = meshNamed(root, 'B').material;
    expect(a).toBeInstanceOf(MeshLambertMaterial);
    expect(a).toBe(b);
    expect(meshNamed(root, 'C').material).toBeInstanceOf(MeshBasicMaterial);
    expect(onDispose).toHaveBeenCalledTimes(1);
  });

  it('converts material arrays', () => {
    const root = new Group();
    root.add(mesh('Multi', [matte(), glow()]));
    convertMaterials(root, toRealtimeMaterial);
    const materials = meshNamed(root, 'Multi').material as Material[];
    expect(materials[0]).toBeInstanceOf(MeshLambertMaterial);
    expect(materials[1]).toBeInstanceOf(MeshBasicMaterial);
  });
});

describe('applyShadowFlags', () => {
  function room(): Group {
    const root = new Group();
    root.add(mesh('StaticMatte', new MeshLambertMaterial()));
    root.add(mesh('StaticGlow', new MeshBasicMaterial()));
    root.add(
      interactive('Chair', { behavior: 'swivel', castShadow: true }, new MeshLambertMaterial()),
    );
    root.add(interactive('KeyC', { behavior: 'pressKey' }, new MeshLambertMaterial()));
    root.add(interactive('Backdrop', { behavior: 'backdrop' }, new MeshBasicMaterial()));
    root.add(interactive('Screen', { behavior: 'focusScreen' }, new MeshBasicMaterial()));
    root.add(
      interactive(
        'Curtain',
        { behavior: 'cloth' },
        new MeshLambertMaterial({ transparent: true, opacity: 0.72 }),
      ),
    );
    const hinted = new Object3D();
    hinted.userData.castShadow = true;
    hinted.add(mesh('Nested', new MeshLambertMaterial()));
    root.getObjectByName('KeyC')?.add(hinted);
    return root;
  }

  it('lets static opaque geometry cast and receive', () => {
    const root = room();
    applyShadowFlags(root);
    const matteMesh = meshNamed(root, 'StaticMatte');
    expect([matteMesh.castShadow, matteMesh.receiveShadow]).toEqual([true, true]);
    // The lamp shade is unlit: it casts, but an unlit surface cannot show a shadow.
    const glowMesh = meshNamed(root, 'StaticGlow');
    expect([glowMesh.castShadow, glowMesh.receiveShadow]).toEqual([true, false]);
  });

  it('lets interactive nodes cast only with the castShadow hint, for the whole subtree', () => {
    const root = room();
    applyShadowFlags(root);
    expect(meshNamed(root, 'ChairMesh').castShadow).toBe(true);
    expect(meshNamed(root, 'KeyCMesh').castShadow).toBe(false);
    expect(meshNamed(root, 'KeyCMesh').receiveShadow).toBe(true);
    expect(meshNamed(root, 'Nested').castShadow).toBe(true);
  });

  it('keeps the backdrop and the screen from blocking the sun', () => {
    const root = room();
    applyShadowFlags(root);
    expect(meshNamed(root, 'BackdropMesh').castShadow).toBe(false);
    expect(meshNamed(root, 'ScreenMesh').castShadow).toBe(false);
  });

  it('leaves translucent meshes out of the shadow map', () => {
    const root = room();
    applyShadowFlags(root);
    const curtain = meshNamed(root, 'CurtainMesh');
    expect([curtain.castShadow, curtain.receiveShadow]).toEqual([false, false]);
  });
});

describe('lighting modes', () => {
  const high = qualityProfile('high', false);
  const low = qualityProfile('low', true);

  it('reads the kind from the scene extras and falls back to realtime', () => {
    const root = new Group();
    root.userData.lighting = 'baked';
    expect(readLightingKind(root)).toBe('baked');
    root.userData.lighting = 'realtime';
    expect(readLightingKind(root)).toBe('realtime');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    root.userData.lighting = 'neon';
    expect(readLightingKind(root)).toBe('realtime');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('builds the mode the GLB asks for', () => {
    const deps = { quality: high, requestShadowUpdate: () => {} };
    expect(createLighting('realtime', deps)).toBeInstanceOf(RealtimeLighting);
    expect(createLighting('baked', deps)).toBeInstanceOf(BakedLighting);
  });

  it('realtime: adds the three lights, with one static shadow map on the high tier', () => {
    const requestShadowUpdate = vi.fn();
    const lighting = createLighting('realtime', { quality: high, requestShadowUpdate });
    const root = new Group();
    const floor = mesh('StaticMatte', matte());
    floor.geometry = new BufferGeometry().setFromPoints([
      new Vector3(0, 0, 0),
      new Vector3(4, 2.8, 4),
      new Vector3(4, 0, 0),
    ]);
    root.add(floor);
    const scene = new Scene();

    lighting.apply(root, scene);

    const realtime = lighting as RealtimeLighting;
    expect(scene.children).toEqual(
      expect.arrayContaining([realtime.hemisphere, realtime.ambient, realtime.sun]),
    );
    expect(realtime.hemisphere.intensity).toBe(REALTIME_LIGHTING.hemisphere.intensity);
    expect(realtime.sun.castShadow).toBe(true);
    expect(realtime.sun.shadow.mapSize.x).toBe(2048);
    expect(meshNamed(root, 'StaticMatte').material).toBeInstanceOf(MeshLambertMaterial);
    expect(meshNamed(root, 'StaticMatte').castShadow).toBe(true);
    expect(requestShadowUpdate).toHaveBeenCalled();

    lighting.dispose();
    expect(scene.children).not.toContain(realtime.sun);
  });

  it('realtime: no shadow map on the low tier', () => {
    const requestShadowUpdate = vi.fn();
    const lighting = createLighting('realtime', { quality: low, requestShadowUpdate });
    const root = new Group();
    root.add(mesh('StaticMatte', matte()));
    lighting.apply(root, new Scene());
    expect((lighting as RealtimeLighting).sun.castShadow).toBe(false);
    expect(meshNamed(root, 'StaticMatte').castShadow).toBe(false);
    lighting.invalidateShadows();
    expect(requestShadowUpdate).not.toHaveBeenCalled();
  });

  it('baked: everything unlit, no lights, no shadows', () => {
    const lighting = createLighting('baked', { quality: high, requestShadowUpdate: () => {} });
    const root = new Group();
    root.add(mesh('StaticMatte', matte()), mesh('Curtain', sheer()));
    const scene = new Scene();
    lighting.apply(root, scene);
    expect(scene.children).toHaveLength(0);
    expect(meshNamed(root, 'StaticMatte').material).toBeInstanceOf(MeshBasicMaterial);
    expect(meshNamed(root, 'Curtain').material).toBeInstanceOf(MeshBasicMaterial);
    expect((meshNamed(root, 'Curtain').material as Material).transparent).toBe(true);
    expect(meshNamed(root, 'StaticMatte').castShadow).toBe(false);
  });
});

describe('fitShadowCamera', () => {
  it('fits the shadow camera around the room as the sun sees it', () => {
    const lighting = new RealtimeLighting({
      shadows: true,
      shadowMapSize: 2048,
      requestShadowUpdate: () => {},
    });
    const box = new Box3(new Vector3(0, 0, 0), new Vector3(4, 2.8, 4));
    fitShadowCamera(lighting.sun, box);

    const camera = lighting.sun.shadow.camera;
    camera.position.copy(lighting.sun.position);
    camera.lookAt(lighting.sun.target.position);
    camera.updateMatrixWorld(true);
    for (let i = 0; i < 8; i++) {
      const corner = new Vector3(i & 1 ? 4 : 0, i & 2 ? 2.8 : 0, i & 4 ? 4 : 0).project(camera);
      expect(Math.abs(corner.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(corner.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(corner.z)).toBeLessThanOrEqual(1);
    }
  });
});
