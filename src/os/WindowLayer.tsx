import { APP_IDS } from '../app/apps';
import { useOS } from './context';
import { Window } from './Window';

/** Base z-index of the windows inside the layer; see styles/desktop.css for the layers. */
const Z_BASE = 1;

/**
 * Renders the open windows. The DOM order is fixed (by app), and the z-order comes from the store
 * as `z-index`: moving a window's DOM node to raise it would blur whatever had focus inside it.
 */
export function WindowLayer() {
  const { wm, compact } = useOS();
  const windows = wm.windows.value;
  const focusedId = wm.focusedId.value;
  const isCompact = compact.value;

  let front: string | null = null;
  for (const win of windows) if (!win.minimized) front = win.id;

  const stable = windows
    .slice()
    .sort((a, b) => APP_IDS.indexOf(a.appId) - APP_IDS.indexOf(b.appId));

  return (
    <div class="lh-windows">
      {stable.map((win) => (
        <Window
          key={win.id}
          win={win}
          z={Z_BASE + windows.indexOf(win)}
          focused={win.id === focusedId}
          compact={isCompact}
          covered={isCompact && win.id !== front}
        />
      ))}
    </div>
  );
}
