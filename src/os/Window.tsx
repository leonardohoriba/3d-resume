import { Maximize2, Minimize2, Minus, X } from 'lucide-preact';
import { useRef } from 'preact/hooks';
import { ui } from '../content/ui-strings';
import { AppHost } from './apps/AppHost';
import { APPS } from './apps/registry';
import { useOS } from './context';
import { AppIcon } from './icons/AppIcon';
import { cx, isEditable, useKeyboardScroll } from './util';
import { EDGES } from './wm/geometry';
import type { WindowState } from './wm/store';
import { useWindowDrag } from './wm/useWindowDrag';

interface WindowProps {
  win: WindowState;
  /** Stacking position: higher is closer to the visitor. */
  z: number;
  focused: boolean;
  compact: boolean;
  /** In the compact layout only the front window shows. */
  covered: boolean;
}

/**
 * One app window: a non-modal dialog with a glass title bar (three colored controls, the app's
 * icon and title) over a nearly opaque content area. Drag the title bar to move it, its edges to
 * resize it, and double-click the title bar to maximize it. Esc leaves a text field first, then
 * closes the window.
 */
export function Window({ win, z, focused, compact, covered }: WindowProps) {
  const os = useOS();
  const { wm } = os;
  const app = APPS[win.appId];
  const ref = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const titleId = `${win.id}-title`;
  useKeyboardScroll(body, titleId);
  const drag = useWindowDrag(wm, win.id, ref, {
    enabled: !compact,
    minSize: app.minSize,
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    if (event.target !== ref.current && isEditable(event.target)) {
      ref.current?.focus({ preventScroll: true });
      return;
    }
    os.closeWindow(win.id);
  };

  const style = compact
    ? { zIndex: String(z) }
    : {
        zIndex: String(z),
        transform: `translate3d(${win.x}px, ${win.y}px, 0)`,
        width: `${win.w}px`,
        height: `${win.h}px`,
      };

  return (
    <section
      id={win.id}
      ref={ref}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      class={cx(
        'lh-window',
        focused && 'is-focused',
        win.maximized && 'is-maximized',
        compact && 'is-compact',
      )}
      hidden={win.minimized || covered}
      style={style}
      onPointerDownCapture={() => {
        if (wm.focusedId.peek() !== win.id) wm.focus(win.id);
      }}
      onFocusCapture={() => {
        if (wm.focusedId.peek() !== win.id) wm.focus(win.id);
      }}
      onKeyDown={onKeyDown}
    >
      {/* A div, not a header: a header here would count as one more banner landmark, beside the
          menu bar's. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer drag handle; the window
          controls and the Window menu offer the same actions to the keyboard. */}
      <div
        class="lh-window__bar"
        {...drag.bar}
        onDblClick={(event) => {
          if (!compact && !(event.target as Element).closest('button')) {
            os.toggleMaximize(win.id);
          }
        }}
      >
        <div class="lh-window__controls">
          <button
            type="button"
            class="lh-ctl lh-ctl--close"
            aria-label={`${ui.desktop.closeWindow} ${app.title}`}
            onClick={() => os.closeWindow(win.id)}
          >
            <X aria-hidden="true" />
          </button>
          <button
            type="button"
            class="lh-ctl lh-ctl--min"
            aria-label={`${ui.desktop.minimizeWindow} ${app.title}`}
            onClick={() => os.minimizeWindow(win.id)}
          >
            <Minus aria-hidden="true" />
          </button>
          {!compact && (
            <button
              type="button"
              class="lh-ctl lh-ctl--max"
              aria-label={`${win.maximized ? ui.desktop.restoreWindow : ui.desktop.maximizeWindow} ${app.title}`}
              onClick={() => os.toggleMaximize(win.id)}
            >
              {win.maximized ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
            </button>
          )}
        </div>
        <h2 id={titleId} class="lh-window__title">
          <AppIcon appId={win.appId} class="lh-window__icon" />
          <span>{app.title}</span>
        </h2>
      </div>
      <div ref={body} class="lh-window__body">
        <AppHost appId={win.appId} windowId={win.id} />
      </div>
      {!compact &&
        !win.maximized &&
        EDGES.map((edge) => (
          <div
            key={edge}
            class={`lh-resize lh-resize--${edge}`}
            aria-hidden="true"
            {...drag.handle(edge)}
          />
        ))}
    </section>
  );
}
