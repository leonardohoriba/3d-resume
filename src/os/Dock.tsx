import { ui } from '../content/ui-strings';
import { VISIBLE_APPS } from './apps/registry';
import { useOS } from './context';
import { AppIcon } from './icons/AppIcon';
import { useRovingFocus } from './util';

/**
 * The floating glass dock: one button per app. A click opens the app, or focuses and restores
 * its window. The dock is one tab stop; the arrow keys move between apps. Hovering or focusing a
 * tile magnifies it and its neighbors (CSS only, and off under reduced motion).
 */
export function Dock() {
  const { wm, openApp } = useOS();
  const open = new Set(wm.windows.value.map((w) => w.appId));
  const focusedApp = wm.focused.value?.appId ?? null;
  const roving = useRovingFocus(VISIBLE_APPS.length, 'horizontal');

  return (
    <nav class="lh-dock-wrap" aria-label={ui.desktop.dockLandmark}>
      <div
        class="lh-dock lh-glass"
        role="toolbar"
        aria-label={ui.desktop.dock}
        aria-orientation="horizontal"
        onKeyDown={roving.onKeyDown}
      >
        {VISIBLE_APPS.map((appId, i) => {
          const isOpen = open.has(appId);
          return (
            <div class="lh-dock__item" key={appId}>
              <button
                type="button"
                class="lh-dock__btn"
                data-dock-app={appId}
                data-active={focusedApp === appId ? '' : undefined}
                tabIndex={roving.tabIndex(i)}
                ref={roving.ref(i)}
                onFocus={roving.onFocus(i)}
                onClick={() => openApp(appId)}
              >
                <AppIcon appId={appId} class="lh-dock__tile" />
                <span class="lh-dock__label">
                  {ui.apps[appId]}
                  {isOpen && <span class="lh-sr-only">, {ui.desktop.appOpen}</span>}
                </span>
                {isOpen && <span class="lh-dock__dot" aria-hidden="true" />}
              </button>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
