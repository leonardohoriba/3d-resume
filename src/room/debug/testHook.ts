/**
 * `window.__room`: a hook for the Playwright specs, installed only when the URL has `?e2e`.
 * It sets camera poses for the review screenshots, measures how much of the view falls outside
 * the room, projects nodes to screen points for the pointer, and reports the behaviors' state.
 */

import {
  Box3,
  Color,
  DoubleSide,
  type Material,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
} from 'three';
import type { Behavior } from '../behaviors/types';
import type { RoomContext } from '../context';
import type { OrbitLimits } from '../core/CameraRig';
import type { OrbitPose } from '../util/cameraFit';

export interface RoomInfo {
  tier: string;
  /** Touch-first device: the pixel ratio caps lower. */
  mobile: boolean;
  lighting: string | null;
  mode: string;
  /** The pixel ratio the canvas draws at now (the adaptive resolution may have lowered it). */
  pixelRatio: number;
  /** The device pixel ratio capped by the tier: where the adaptive resolution starts. */
  fullPixelRatio: number;
  /** The lowest pixel ratio the adaptive resolution steps down to. */
  minPixelRatio: number;
  /** Whether the shadow map is on. */
  shadows: boolean;
  /** Frame-rate cap for ambient-only frames (0 means none). */
  ambientFps: number;
  /** The computer screen's texture in pixels, or null before it exists. */
  screenTexture: { width: number; height: number } | null;
  /** Seconds the next flight into the screen (or back) takes. */
  flightDuration: number;
  drawCalls: number;
  triangles: number;
  /** Frames drawn since load; it stands still while the loop is paused. */
  frames: number;
  running: boolean;
  /** The loop is held (the desktop is open). */
  paused: boolean;
}

/** A node's center projected to the viewport, in CSS pixels (what `page.mouse` takes). */
export interface ScreenPoint {
  x: number;
  y: number;
  /** In front of the camera and inside the viewport. */
  visible: boolean;
}

/** A behavior's state: who it is, whether it is hovered, and its own `inspect()` fields. */
export interface BehaviorSnapshot {
  name: string;
  behavior: string;
  label: string | null;
  pointer: string;
  hovered: boolean;
  [field: string]: unknown;
}

export interface InteractionInfo {
  /** Raycasts since load. */
  raycasts: number;
  hovered: string | null;
  /** The canvas cursor (`pointer` over an interactive node). */
  cursor: string;
  /** Whether input reaches the room (the app phase is `room`). */
  active: boolean;
  /** Times `onScreenActivate` and `onMusicToggle` fired since the hook was installed. */
  screenActivations: number;
  musicToggles: number;
  /** Sound effects started, and the audio state. */
  soundsPlayed: number;
  audio: string;
  /** Whether ambient animations run (and keep the room rendering). */
  ambient: boolean;
}

export interface GapReport {
  /** Pixels that show the clear color or the backdrop outside the window. */
  gapPixels: number;
  totalPixels: number;
}

export interface RoomTestHook {
  getPose(): OrbitPose;
  /** Sets a pose without damping and resolves once it is on screen. */
  setPose(pose: Partial<OrbitPose>): Promise<void>;
  /** The default pose, scaled for the viewport. */
  homePose(): OrbitPose;
  getLimits(): OrbitLimits;
  info(): RoomInfo;
  /**
   * Renders once with everything outside the room painted magenta (the clear color, and the
   * backdrop wherever it is not seen through the window), counts those pixels, then renders the
   * normal frame again.
   */
  measureGap(): GapReport;
  /** Where a named node's center is on screen, or null if there is no such node. */
  screenPoint(name: string): ScreenPoint | null;
  /** The state of the behavior on a named node, or null. */
  behavior(name: string): BehaviorSnapshot | null;
  behaviors(): BehaviorSnapshot[];
  interaction(): InteractionInfo;
  /**
   * Holds the ambient clock at `seconds` (null lets it run) and resolves once that is on screen.
   * Zero puts every ambient animation at rest, for deterministic shots and pointer targets.
   */
  setAmbientTime(seconds: number | null): Promise<void>;
  /**
   * Shows the flight into the screen frozen at `progress` (0 to 1) from the current orbit pose,
   * and resolves once that is on screen. Null returns to the orbit pose.
   */
  previewFlight(progress: number | null): Promise<void>;
}

declare global {
  interface Window {
    __room?: RoomTestHook;
  }
}

const GAP = new Color(1, 0, 1);

const twoFrames = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

export function installTestHook(ctx: RoomContext): void {
  const { rig, renderer, scene, ticker, callbacks } = ctx;

  const draw = (): void => renderer.render(scene, rig.camera);

  const screenTexture = (): { width: number; height: number } | null => {
    let size: { width: number; height: number } | null = null;
    ctx.room?.getObjectByName('Screen')?.traverse((object) => {
      const map = ((object as Mesh).material as MeshBasicMaterial | undefined)?.map;
      const image = map?.image as { width?: number; height?: number } | undefined;
      if (!size && image?.width && image.height)
        size = { width: image.width, height: image.height };
    });
    return size;
  };

  // Count the callbacks the behaviors fire, then hand over to the app's own.
  const counts = { screenActivations: 0, musicToggles: 0 };
  const onScreenActivate = callbacks.onScreenActivate;
  const onMusicToggle = callbacks.onMusicToggle;
  callbacks.onScreenActivate = () => {
    counts.screenActivations += 1;
    onScreenActivate?.();
  };
  callbacks.onMusicToggle = () => {
    counts.musicToggles += 1;
    onMusicToggle?.();
  };

  const snapshot = (behavior: Behavior): BehaviorSnapshot => ({
    ...behavior.inspect?.(),
    name: behavior.node.name,
    behavior: behavior.behavior,
    label: behavior.label,
    pointer: behavior.pointer,
    hovered: ctx.interaction?.hovered === behavior,
  });

  const hook: RoomTestHook = {
    getPose: () => rig.getPose(),
    async setPose(pose) {
      rig.setPose(pose);
      draw();
      ticker.requestFrame();
      await twoFrames();
    },
    homePose: () => rig.defaultPose(),
    getLimits: () => rig.getLimits(),
    info() {
      const info = renderer.renderer.info.render;
      return {
        tier: ctx.quality.tier,
        mobile: ctx.quality.mobile,
        lighting: ctx.lighting?.kind ?? null,
        mode: rig.mode,
        pixelRatio: renderer.pixelRatio,
        fullPixelRatio: renderer.fullPixelRatio,
        minPixelRatio: ctx.quality.minPixelRatio,
        shadows: renderer.shadows,
        ambientFps: ctx.quality.ambientFps,
        screenTexture: screenTexture(),
        flightDuration: rig.flightDuration(),
        drawCalls: info.calls,
        triangles: info.triangles,
        frames: ticker.frames,
        running: ticker.isRunning,
        paused: ticker.isPaused,
      };
    },
    measureGap() {
      const gl = renderer.renderer.getContext();
      const backdrop = ctx.room?.getObjectByName('Backdrop');
      const opening = backdrop?.userData.opening as
        | {
            center: [number, number, number];
            size: [number, number];
            normal: [number, number, number];
          }
        | undefined;

      // An opaque black quad in the window opening hides the part of the backdrop that is
      // legitimately seen through the window; anything else of it, and the clear color, is gap.
      const restore: Array<[Mesh, Material | Material[]]> = [];
      const gapMaterial = new MeshBasicMaterial({ color: GAP, side: DoubleSide });
      backdrop?.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        restore.push([mesh, mesh.material]);
        mesh.material = gapMaterial;
      });
      const windowQuad = opening
        ? new Mesh(
            new PlaneGeometry(opening.size[0], opening.size[1]),
            new MeshBasicMaterial({ color: 0x000000, side: DoubleSide }),
          )
        : null;
      if (windowQuad && opening) {
        windowQuad.position.set(...opening.center);
        windowQuad.lookAt(new Vector3(...opening.center).add(new Vector3(...opening.normal)));
        windowQuad.renderOrder = -1;
        scene.add(windowQuad);
      }

      const three = renderer.renderer;
      const clear = three.getClearColor(new Color());
      const clearAlpha = three.getClearAlpha();
      three.setClearColor(GAP, 1);
      draw();
      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

      three.setClearColor(clear, clearAlpha);
      for (const [mesh, material] of restore) mesh.material = material;
      gapMaterial.dispose();
      if (windowQuad) {
        scene.remove(windowQuad);
        windowQuad.geometry.dispose();
        (windowQuad.material as Material).dispose();
      }
      draw();

      let gapPixels = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if ((pixels[i] ?? 0) > 245 && (pixels[i + 1] ?? 255) < 10 && (pixels[i + 2] ?? 0) > 245) {
          gapPixels += 1;
        }
      }
      return { gapPixels, totalPixels: width * height };
    },
    screenPoint(name) {
      const node = ctx.room?.getObjectByName(name);
      if (!node) return null;
      node.updateWorldMatrix(true, true);
      const center = new Box3().setFromObject(node).getCenter(new Vector3());
      rig.camera.updateMatrixWorld();
      const ndc = center.project(rig.camera);
      const rect = ctx.canvas.getBoundingClientRect();
      return {
        x: rect.left + ((ndc.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - ndc.y) / 2) * rect.height,
        visible: ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1,
      };
    },
    behavior(name) {
      const behavior = ctx.behaviors.find((b) => b.node.name === name);
      return behavior ? snapshot(behavior) : null;
    },
    behaviors: () => ctx.behaviors.map(snapshot),
    interaction() {
      const interaction = ctx.interaction;
      return {
        raycasts: interaction?.raycasts ?? 0,
        hovered: interaction?.hoveredName ?? null,
        cursor: ctx.canvas.style.cursor,
        active: interaction?.isActive ?? false,
        ...counts,
        soundsPlayed: ctx.audio.played,
        audio: ctx.audio.state,
        ambient: ctx.ambient.running,
      };
    },
    async setAmbientTime(seconds) {
      ctx.ambient.freeze(seconds);
      await twoFrames();
    },
    async previewFlight(progress) {
      rig.previewFlight(progress);
      draw();
      ticker.requestFrame();
      await twoFrames();
    },
  };

  globalThis.window.__room = hook;
}
