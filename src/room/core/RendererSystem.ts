/**
 * The WebGL2 renderer: output color, pixel ratio, adaptive resolution and context loss.
 *
 * Tone mapping is off on purpose. Every surface color is a palette color baked into the vertex
 * colors, and the unlit surfaces (screens, lamp shade, the view out of the window) must show that
 * color exactly. The lights are tuned so lit surfaces stay below 1.0, so there is nothing for a
 * tone mapper to compress; ACES and AgX would only desaturate and darken the pastel palette.
 * The `#debug` panel can switch tone mapping on to compare.
 */

import {
  type Camera,
  Color,
  type ColorRepresentation,
  NoToneMapping,
  PCFShadowMap,
  type Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { QualityProfile } from './quality';

/** Average frame time above which the resolution steps down. */
export const SLOW_FRAME_MS = 22;
/** How much the pixel ratio drops per step. */
export const PIXEL_RATIO_STEP = 0.25;
/** Frames averaged before a decision. */
const SAMPLE_FRAMES = 30;

/**
 * Lowers the pixel ratio while frames are slow. Feed it the time between consecutive frames of a
 * continuous run; it answers with a new pixel ratio when one step down is due.
 */
export class AdaptiveResolution {
  private samples: number[] = [];
  private readonly min: number;
  private readonly sampleFrames: number;

  constructor(min: number, sampleFrames = SAMPLE_FRAMES) {
    this.min = min;
    this.sampleFrames = sampleFrames;
  }

  /** Returns the pixel ratio to switch to, or null to keep the current one. */
  sample(frameMs: number, current: number): number | null {
    // A long gap is a stall (a tab switch, a GC pause), not the steady frame rate.
    if (frameMs > 250) return null;
    this.samples.push(frameMs);
    if (this.samples.length < this.sampleFrames) return null;
    const average = this.samples.reduce((sum, ms) => sum + ms, 0) / this.samples.length;
    this.samples = [];
    if (average <= SLOW_FRAME_MS || current <= this.min) return null;
    return Math.max(this.min, current - PIXEL_RATIO_STEP);
  }

  reset(): void {
    this.samples = [];
  }
}

export interface RendererSystemOptions {
  quality: QualityProfile;
  /** The canvas clear color: only visible where no geometry covers the view. */
  clearColor: ColorRepresentation;
  /** The WebGL context was lost. The room cannot recover from it. */
  onContextLost: () => void;
}

export class RendererSystem {
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;

  private readonly quality: QualityProfile;
  private readonly adaptive: AdaptiveResolution;
  private readonly onContextLost: () => void;
  /** The pixel ratio the device asks for, capped by the tier. */
  private targetPixelRatio = 1;
  /** Lowered by the adaptive resolution; never above `targetPixelRatio`. */
  private pixelRatioCeiling = Number.POSITIVE_INFINITY;
  private width = 1;
  private height = 1;
  private lost = false;

  constructor(canvas: HTMLCanvasElement, options: RendererSystemOptions) {
    this.canvas = canvas;
    this.quality = options.quality;
    this.onContextLost = options.onContextLost;
    this.adaptive = new AdaptiveResolution(options.quality.minPixelRatio);

    // Listen before creating the context: a context can be lost while it is being created.
    canvas.addEventListener('webglcontextlost', this.handleContextLost);

    this.renderer = new WebGLRenderer({
      canvas,
      antialias: options.quality.antialias,
      alpha: false,
      powerPreference: 'high-performance',
      // Phase 6 masks the view out of the window with the stencil buffer.
      stencil: true,
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearColor(new Color(options.clearColor), 1);

    const shadows = this.renderer.shadowMap;
    shadows.enabled = options.quality.shadows;
    shadows.type = PCFShadowMap;
    // The room is static: the shadow map renders once after load, then only on request.
    shadows.autoUpdate = false;
  }

  get isContextLost(): boolean {
    return this.lost;
  }

  get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  /** The device pixel ratio capped by the tier: the pixel ratio before any adaptive step down. */
  get fullPixelRatio(): number {
    return this.targetPixelRatio;
  }

  /** Whether the shadow map is on (the high tier). */
  get shadows(): boolean {
    return this.renderer.shadowMap.enabled;
  }

  /** Width / height of the canvas. */
  get aspect(): number {
    return this.width / this.height;
  }

  setSize(width: number, height: number, devicePixelRatio: number): void {
    this.width = width;
    this.height = height;
    this.targetPixelRatio = Math.min(devicePixelRatio, this.quality.maxPixelRatio);
    this.adaptive.reset();
    this.applySize();
  }

  /** Feeds the adaptive resolution. Returns true when the pixel ratio changed. */
  sampleFrame(ms: number): boolean {
    const next = this.adaptive.sample(ms, this.pixelRatio);
    if (next === null) return false;
    this.pixelRatioCeiling = next;
    this.applySize();
    return true;
  }

  /** Draws the next frame's shadow map (the map is static otherwise). */
  invalidateShadows(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  render(scene: Scene, camera: Camera): void {
    if (this.lost) return;
    this.renderer.render(scene, camera);
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.dispose();
  }

  private applySize(): void {
    const ratio = Math.min(this.targetPixelRatio, this.pixelRatioCeiling);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    // CSS sizes the canvas (`.scene`), so three must not write inline styles.
    this.renderer.setSize(this.width, this.height, false);
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    if (this.lost) return;
    this.lost = true;
    this.onContextLost();
  };
}
