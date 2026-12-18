/**
 * The `#debug` panel (also `?debug`). lil-gui loads only here, so it never weighs on the room
 * chunk. It shows the renderer's numbers, copies the camera pose, tweaks the lights, unlocks the
 * orbit limits and switches the quality tier (which reloads the page with `?tier=`).
 */

import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  type Material,
  type Mesh,
  NeutralToneMapping,
  NoToneMapping,
  type ToneMapping,
} from 'three';
import type { RoomContext } from '../context';
import { QUALITY_TIERS } from '../core/quality';
import { RealtimeLighting } from '../lighting/RealtimeLighting';

const TONE_MAPPINGS: Record<string, ToneMapping> = {
  None: NoToneMapping,
  ACES: ACESFilmicToneMapping,
  AgX: AgXToneMapping,
  Neutral: NeutralToneMapping,
};

const round = (value: number, digits = 3): number => Number(value.toFixed(digits));

export async function createDebugPanel(ctx: RoomContext): Promise<() => void> {
  const { default: GUI } = await import('lil-gui');
  const { renderer, rig, ticker } = ctx;
  const three = renderer.renderer;
  const redraw = (): void => ticker.requestFrame();

  const gui = new GUI({ title: 'Room debug' });

  // --- Numbers --------------------------------------------------------------------------------
  const stats = {
    fps: 0,
    drawCalls: 0,
    triangles: 0,
    pixelRatio: renderer.pixelRatio,
    tier: ctx.quality.tier,
    mode: rig.mode,
    continuous: false,
  };
  const numbers = gui.addFolder('Renderer');
  numbers.add(stats, 'fps').name('frames / s').disable().listen();
  numbers.add(stats, 'drawCalls').name('draw calls').disable().listen();
  numbers.add(stats, 'triangles').disable().listen();
  numbers.add(stats, 'pixelRatio').name('pixel ratio').disable().listen();
  numbers.add(stats, 'mode').name('camera').disable().listen();
  // On-demand rendering shows 0 frames / s when idle; this keeps frames coming to measure.
  numbers.add(stats, 'continuous').name('render continuously').onChange(redraw);
  const stopContinuous = ticker.add(() => stats.continuous);

  // --- Interaction ----------------------------------------------------------------------------
  const interaction = ctx.interaction;
  const input = {
    raycasts: 0,
    // A getter, so `listen()` shows the hovered node as soon as it changes.
    get hovered(): string {
      return interaction?.hoveredName ?? 'none';
    },
    get ambient(): boolean {
      return ctx.ambient.running;
    },
  };
  const inputFolder = gui.addFolder('Interaction');
  inputFolder.add(input, 'raycasts').name('raycasts / s').disable().listen();
  inputFolder.add(input, 'hovered').name('hovered').disable().listen();
  inputFolder.add(input, 'ambient').name('ambient motion').disable().listen();

  let lastFrames = ticker.frames;
  let lastRaycasts = interaction?.raycasts ?? 0;
  const timer = setInterval(() => {
    const info = three.info.render;
    stats.fps = ticker.frames - lastFrames;
    lastFrames = ticker.frames;
    const raycasts = interaction?.raycasts ?? 0;
    input.raycasts = raycasts - lastRaycasts;
    lastRaycasts = raycasts;
    stats.drawCalls = info.calls;
    stats.triangles = info.triangles;
    stats.pixelRatio = renderer.pixelRatio;
    stats.mode = rig.mode;
  }, 1000);

  // --- Camera ---------------------------------------------------------------------------------
  const camera = gui.addFolder('Camera');
  const cameraActions = {
    unlockLimits: false,
    copyPose: () => {
      const pose = rig.getPose();
      const text = JSON.stringify(
        {
          position: rig.camera.position.toArray().map((v) => round(v)),
          target: rig.controls.target.toArray().map((v) => round(v)),
          fov: rig.camera.fov,
          orbit: {
            distance: round(pose.distance),
            polar: round(pose.polar),
            azimuth: round(pose.azimuth),
          },
        },
        null,
        2,
      );
      console.info(`[room] camera pose\n${text}`);
      void navigator.clipboard?.writeText(text).catch(() => {});
    },
    reset: () => rig.reset(),
  };
  camera.add(cameraActions, 'copyPose').name('copy camera pose');
  camera.add(cameraActions, 'reset').name('back to default');
  camera
    .add(cameraActions, 'unlockLimits')
    .name('unlock limits')
    .onChange((unlocked: boolean) => rig.setLimitsUnlocked(unlocked));

  // --- Output ---------------------------------------------------------------------------------
  const output = gui.addFolder('Output').close();
  const outputState = {
    toneMapping:
      Object.keys(TONE_MAPPINGS).find((key) => TONE_MAPPINGS[key] === three.toneMapping) ?? 'None',
    exposure: three.toneMappingExposure,
  };
  const refreshMaterials = (): void => {
    ctx.scene.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) material.needsUpdate = true;
    });
  };
  output
    .add(outputState, 'toneMapping', Object.keys(TONE_MAPPINGS))
    .name('tone mapping')
    .onChange((key: string) => {
      three.toneMapping = TONE_MAPPINGS[key] ?? NoToneMapping;
      refreshMaterials();
      redraw();
    });
  output.add(outputState, 'exposure', 0.3, 2, 0.01).onChange((value: number) => {
    three.toneMappingExposure = value;
    redraw();
  });

  // --- Lights ---------------------------------------------------------------------------------
  const lighting = ctx.lighting;
  if (lighting instanceof RealtimeLighting) {
    const lights = gui.addFolder('Lights');
    const { hemisphere, ambient, sun } = lighting;
    const colors = {
      sky: `#${hemisphere.color.getHexString()}`,
      ground: `#${hemisphere.groundColor.getHexString()}`,
      sun: `#${sun.color.getHexString()}`,
    };
    const relight = (): void => {
      lighting.invalidateShadows();
      redraw();
    };
    const resun = (): void => {
      if (ctx.room) lighting.refitShadows(ctx.room);
      redraw();
    };
    lights.add(hemisphere, 'intensity', 0, 4, 0.05).name('hemisphere').onChange(redraw);
    lights
      .addColor(colors, 'sky')
      .onChange((value: string) => hemisphere.color.set(value))
      .onFinishChange(redraw);
    lights
      .addColor(colors, 'ground')
      .onChange((value: string) => hemisphere.groundColor.set(value))
      .onFinishChange(redraw);
    lights.add(ambient, 'intensity', 0, 2, 0.05).name('ambient').onChange(redraw);
    lights.add(sun, 'intensity', 0, 6, 0.05).name('sun').onChange(redraw);
    lights
      .addColor(colors, 'sun')
      .name('sun color')
      .onChange((value: string) => sun.color.set(value))
      .onFinishChange(redraw);
    lights.add(sun.position, 'x', -10, 10, 0.1).name('sun x').onChange(resun);
    lights.add(sun.position, 'y', 0, 12, 0.1).name('sun y').onChange(resun);
    lights.add(sun.position, 'z', -10, 10, 0.1).name('sun z').onChange(resun);
    if (sun.castShadow) {
      lights.add(sun.shadow, 'intensity', 0, 1, 0.01).name('shadow strength').onChange(relight);
      lights.add(sun.shadow, 'radius', 0, 8, 0.1).name('shadow softness').onChange(relight);
      lights.add(sun.shadow, 'bias', -0.005, 0.005, 0.0001).name('shadow bias').onChange(relight);
    }
  }

  // --- Quality --------------------------------------------------------------------------------
  const quality = gui.addFolder('Quality');
  quality
    .add(stats, 'tier', QUALITY_TIERS)
    .name('tier (reloads)')
    .onFinishChange((tier: string) => {
      const url = new URL(globalThis.location.href);
      url.searchParams.set('tier', tier);
      globalThis.location.assign(url.toString());
    });

  return () => {
    clearInterval(timer);
    stopContinuous();
    gui.destroy();
  };
}
