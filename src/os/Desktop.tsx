import { AboutSite } from './AboutSite';
import { useOS } from './context';
import { DesktopIcons } from './DesktopIcons';
import { Dock } from './Dock';
import { MenuBar } from './MenuBar';
import { StickyNote } from './StickyNote';
import { Wallpaper } from './Wallpaper';
import { WindowLayer } from './WindowLayer';

/**
 * The whole desktop, back to front: wallpaper, desktop items (welcome note and icons), windows,
 * the "About this site" panel, the dock and the menu bar.
 */
export function Desktop() {
  const { wm } = useOS();
  return (
    <>
      <Wallpaper />
      <div
        class="lh-desktop"
        onPointerDown={(event) => {
          // A press on the bare desktop leaves the windows open but none focused.
          if (event.target === event.currentTarget) wm.blur();
        }}
      >
        <StickyNote />
        <DesktopIcons />
      </div>
      <WindowLayer />
      <AboutSite />
      <Dock />
      <MenuBar />
    </>
  );
}
