/**
 * Quality tiers. `high` gets antialiasing and the shadow map; `low` (phones and weak machines)
 * gets neither. `?tier=high` or `?tier=low` overrides the detection, for testing and for the
 * `#debug` tier switch.
 *
 * No three.js here: the entry imports this module before the room chunk loads.
 */

export type QualityTier = 'high' | 'low';

export const QUALITY_TIERS: readonly QualityTier[] = ['high', 'low'];

/** What the detection looks at. `readQualitySignals` reads them from the browser. */
export interface QualitySignals {
  /** The primary pointer is coarse (a finger). */
  coarsePointer: boolean;
  /** The screen's shorter side, in CSS pixels. */
  shortSide: number;
  /** `navigator.hardwareConcurrency`, when the browser reports it. */
  cores?: number;
  /** `navigator.deviceMemory` in GB (Chromium only, capped at 8), when the browser reports it. */
  memory?: number;
  /** The `?tier=` query parameter. */
  override?: string | null;
}

export interface QualityProfile {
  readonly tier: QualityTier;
  /** Touch-first device: caps the pixel ratio lower. */
  readonly mobile: boolean;
  readonly antialias: boolean;
  /** One static shadow map for the sun. */
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  /** Device pixel ratio cap. */
  readonly maxPixelRatio: number;
  /** The adaptive resolution never steps below this. */
  readonly minPixelRatio: number;
  /**
   * Frame-rate cap while only ambient animations need frames (the chair swaying). 0 renders them
   * on every display frame.
   */
  readonly ambientFps: number;
}

/** Shorter side below which a touch screen counts as a phone (small tablets included). */
export const SMALL_SCREEN = 768;
/** Fewer logical cores than this means a weak machine. */
export const MIN_CORES = 4;
/** Less memory than this (GB) means a weak machine. */
export const MIN_MEMORY = 4;
/** The low tier draws ambient-only frames at this rate, to spare phone batteries. */
export const LOW_TIER_AMBIENT_FPS = 30;

export function isQualityTier(value: unknown): value is QualityTier {
  return typeof value === 'string' && (QUALITY_TIERS as readonly string[]).includes(value);
}

export function detectTier(signals: QualitySignals): QualityTier {
  if (isQualityTier(signals.override)) return signals.override;
  if (signals.coarsePointer && signals.shortSide < SMALL_SCREEN) return 'low';
  if (signals.cores !== undefined && signals.cores < MIN_CORES) return 'low';
  if (signals.memory !== undefined && signals.memory < MIN_MEMORY) return 'low';
  return 'high';
}

export function qualityProfile(tier: QualityTier, mobile: boolean): QualityProfile {
  const maxPixelRatio = mobile ? 1.5 : 2;
  return {
    tier,
    mobile,
    antialias: tier === 'high',
    shadows: tier === 'high',
    shadowMapSize: 2048,
    maxPixelRatio,
    minPixelRatio: Math.min(1, maxPixelRatio),
    ambientFps: tier === 'low' ? LOW_TIER_AMBIENT_FPS : 0,
  };
}

export function readQualitySignals(): QualitySignals {
  const nav = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined;
  const coarsePointer =
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(pointer: coarse)').matches;
  const screen = globalThis.screen as Screen | undefined;
  const shortSide = screen
    ? Math.min(screen.width, screen.height)
    : Math.min(globalThis.innerWidth ?? 0, globalThis.innerHeight ?? 0);
  let override: string | null = null;
  try {
    override = new URLSearchParams(globalThis.location?.search ?? '').get('tier');
  } catch {
    override = null;
  }
  return {
    coarsePointer,
    shortSide,
    cores: nav?.hardwareConcurrency || undefined,
    memory: nav?.deviceMemory || undefined,
    override,
  };
}

/** Detects the tier from the browser and builds its profile. */
export function detectQuality(signals: QualitySignals = readQualitySignals()): QualityProfile {
  return qualityProfile(detectTier(signals), signals.coarsePointer);
}
