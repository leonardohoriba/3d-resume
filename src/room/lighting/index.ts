import type { QualityProfile } from '../core/quality';
import { BakedLighting } from './BakedLighting';
import type { LightingKind, LightingMode } from './LightingMode';
import { RealtimeLighting } from './RealtimeLighting';

export { BakedLighting } from './BakedLighting';
export type { LightingKind, LightingMode } from './LightingMode';
export { readLightingKind } from './LightingMode';
export { REALTIME_LIGHTING, RealtimeLighting } from './RealtimeLighting';

export interface LightingDeps {
  quality: QualityProfile;
  /** Draws the shadow map on the next frame and asks for that frame. */
  requestShadowUpdate: () => void;
}

/** Builds the lighting mode the GLB asks for. A baked room never uses the shadow map. */
export function createLighting(kind: LightingKind, deps: LightingDeps): LightingMode {
  if (kind === 'baked') return new BakedLighting();
  return new RealtimeLighting({
    shadows: deps.quality.shadows,
    shadowMapSize: deps.quality.shadowMapSize,
    requestShadowUpdate: deps.requestShadowUpdate,
  });
}
