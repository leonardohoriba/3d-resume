/**
 * `toggleMusic`: the radio. A click asks the app to open or close the music player through
 * `callbacks.onMusicToggle`. With `features.music` off (no track chosen yet) the radio is plain
 * furniture: no pointer cursor, no click.
 */

import type { BehaviorFactory } from './types';

export const toggleMusic: BehaviorFactory<'toggleMusic'> = ({ node, label }, ctx) => {
  const enabled = ctx.features.music;
  let toggles = 0;
  return {
    behavior: 'toggleMusic',
    node,
    label,
    pointer: enabled ? 'interactive' : 'solid',
    onClick() {
      if (!enabled) return;
      toggles += 1;
      ctx.callbacks.onMusicToggle?.();
    },
    inspect: () => ({ enabled, toggles }),
    dispose() {},
  };
};
