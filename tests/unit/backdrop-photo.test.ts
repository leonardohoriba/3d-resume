/**
 * The backdrop photo at runtime: picking the file for a tier (src/room/core/backdropPhoto.ts) and
 * the curved surface it lies on (src/room/behaviors/backdropPhoto.ts). The behavior's fade is in
 * behaviors-special.test.ts.
 */
import { Texture, Triangle, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createPhotoMaterial, createPhotoSurface } from '../../src/room/behaviors/backdropPhoto';
import type { BackdropPhotoMeta } from '../../src/room/contract';
import { pickBackdropPhoto } from '../../src/room/core/backdropPhoto';

const OPENING = {
  center: [0, 1.6, 1.55] as [number, number, number],
  size: [1.8, 1.3] as [number, number],
  normal: [1, 0, 0] as [number, number, number],
};

const PLACEMENT = { from: -1.2, to: 0.3, bottom: -1, top: 2.5 };

const META: BackdropPhotoMeta = {
  radius: 3.8,
  image: PLACEMENT,
  surface: PLACEMENT,
  files: {
    high: { width: 2048, height: 1500, bytes: 200_000 },
    low: { width: 1024, height: 750, bytes: 50_000 },
  },
};

const FILES = {
  '../assets/backdrop-high.webp': '/assets/backdrop-high-abc.webp',
  '../assets/backdrop-low.webp': '/assets/backdrop-low-def.webp',
};

describe('pickBackdropPhoto', () => {
  it('picks the file for the tier', () => {
    expect(pickBackdropPhoto(FILES, META, 'high')).toEqual({
      url: '/assets/backdrop-high-abc.webp',
      level: 'high',
      meta: META,
    });
    expect(pickBackdropPhoto(FILES, META, 'low')?.url).toBe('/assets/backdrop-low-def.webp');
  });

  it('gives nothing without a photo, or when the visitor saves data', () => {
    expect(pickBackdropPhoto({}, undefined, 'high')).toBeNull();
    expect(pickBackdropPhoto(FILES, undefined, 'high')).toBeNull();
    expect(pickBackdropPhoto({}, META, 'high')).toBeNull();
    expect(pickBackdropPhoto(FILES, META, 'high', true)).toBeNull();
  });
});

describe('createPhotoSurface', () => {
  const geometry = createPhotoSurface(OPENING, META, 12);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const index = geometry.getIndex();
  const axis = new Vector3(OPENING.center[0], 0, OPENING.center[2]);
  const vertex = (i: number) => new Vector3(position.getX(i), position.getY(i), position.getZ(i));
  const texel = (i: number) => new Vector2(uv.getX(i), uv.getY(i));

  it('lies on the cylinder around the window’s vertical axis', () => {
    expect(position.count).toBe(26);
    for (let i = 0; i < position.count; i++) {
      const p = vertex(i);
      expect(Math.hypot(p.x - axis.x, p.z - axis.z)).toBeCloseTo(META.radius, 6);
      expect([META.surface.bottom, META.surface.top]).toContain(p.y);
      // Out of the window: the normal is +X, so the photo is at negative X.
      expect(p.x).toBeLessThan(0);
    }
  });

  it('puts the image upright and unmirrored: its left at +Z, its top at the top', () => {
    let left = 0;
    let right = 0;
    for (let i = 1; i < position.count; i++) {
      if (vertex(i).z > vertex(left).z) left = i;
      if (vertex(i).z < vertex(right).z) right = i;
    }
    // Looking out of the window (toward -X), +Z is on the left: the image's left edge, u = 0.
    expect(texel(left).x).toBeCloseTo(0, 6);
    expect(texel(right).x).toBeCloseTo(1, 6);
    for (let i = 0; i < position.count; i++) {
      // The texture's first row is the photo's top (flipY off): v = 0 at the top.
      expect(texel(i).y).toBeCloseTo(vertex(i).y === META.surface.top ? 0 : 1, 6);
    }
  });

  it('runs its UVs past the image where the surface does', () => {
    const wider = createPhotoSurface(
      OPENING,
      { ...META, surface: { from: -1.4, to: 0.5, bottom: -2, top: 4 } },
      8,
    );
    const u = wider.getAttribute('uv');
    let [minU, maxU, minV, maxV] = [1, 0, 1, 0];
    for (let i = 0; i < u.count; i++) {
      minU = Math.min(minU, u.getX(i));
      maxU = Math.max(maxU, u.getX(i));
      minV = Math.min(minV, u.getY(i));
      maxV = Math.max(maxV, u.getY(i));
    }
    expect(minU).toBeLessThan(0);
    expect(maxU).toBeGreaterThan(1);
    expect(minV).toBeLessThan(0);
    expect(maxV).toBeGreaterThan(1);
  });

  it('faces the axis, so it shows from inside the room', () => {
    expect(index).not.toBeNull();
    if (!index) return;
    const triangle = new Triangle();
    const normal = new Vector3();
    const center = new Vector3();
    for (let t = 0; t < index.count; t += 3) {
      triangle.set(vertex(index.getX(t)), vertex(index.getX(t + 1)), vertex(index.getX(t + 2)));
      triangle.getNormal(normal);
      triangle.getMidpoint(center);
      const toAxis = new Vector3(axis.x - center.x, 0, axis.z - center.z).normalize();
      expect(normal.dot(toAxis)).toBeGreaterThan(0.99);
    }
  });
});

describe('createPhotoMaterial', () => {
  it('is unlit, as graded, starts invisible and never writes depth', () => {
    const texture = new Texture();
    const material = createPhotoMaterial(texture);
    expect(material.map).toBe(texture);
    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(0);
    expect(material.depthWrite).toBe(false);
    expect(material.toneMapped).toBe(false);
  });
});
