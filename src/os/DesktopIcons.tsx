import { useRef, useState } from 'preact/hooks';
import type { AppId } from '../app/apps';
import { ui } from '../content/ui-strings';
import { VISIBLE_APPS } from './apps/registry';
import { useOS } from './context';
import { AppIcon } from './icons/AppIcon';
import { cx, useRovingFocus } from './util';

/**
 * The column of labeled app icons on the right edge of the desktop. As on a real desktop, a click
 * selects and a double-click opens. A tap (touch) and Enter or Space open right away. The column
 * is one tab stop; the up and down arrows move between icons.
 */
export function DesktopIcons() {
  const { openApp, wm } = useOS();
  const [selected, setSelected] = useState<AppId | null>(null);
  const pointerType = useRef('');
  const roving = useRovingFocus(VISIBLE_APPS.length, 'vertical');

  const onClick = (appId: AppId, event: MouseEvent) => {
    // `detail` is 0 when the keyboard "clicked" the button.
    if (event.detail === 0 || pointerType.current === 'touch' || pointerType.current === 'pen') {
      openApp(appId);
    } else {
      setSelected(appId);
    }
  };

  return (
    <nav class="lh-icons" aria-label={ui.desktop.desktopIcons}>
      <ul class="lh-icons__list" onKeyDown={roving.onKeyDown}>
        {VISIBLE_APPS.map((appId, i) => (
          <li key={appId}>
            <button
              type="button"
              class={cx('lh-icon', selected === appId && 'is-selected')}
              tabIndex={roving.tabIndex(i)}
              ref={roving.ref(i)}
              onFocus={roving.onFocus(i)}
              onBlur={() => setSelected(null)}
              onPointerDown={(event) => {
                pointerType.current = event.pointerType;
                // As on a real desktop, pressing an icon makes the desktop the active "app".
                wm.blur();
              }}
              onClick={(event) => onClick(appId, event)}
              onDblClick={() => openApp(appId)}
            >
              <AppIcon appId={appId} class="lh-icon__tile" />
              <span class="lh-icon__label">{ui.apps[appId]}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
