import type { AppId } from '../../app/apps';
import { APPS } from '../apps/registry';
import { cx } from '../util';

interface AppIconProps {
  appId: AppId;
  /** Sets the tile's size through `--tile-size` in CSS; see `.lh-tile` in styles/glass.css. */
  class?: string;
}

/**
 * An app's icon: a Lucide glyph on a squircle tile filled with the app's gradient. Decorative:
 * the button or label next to it names the app.
 */
export function AppIcon({ appId, class: className }: AppIconProps) {
  const app = APPS[appId];
  const Glyph = app.icon;
  return (
    <span
      class={cx('lh-tile', className)}
      style={{ '--tile-a': app.tile.from, '--tile-b': app.tile.to }}
      aria-hidden="true"
    >
      <span class="lh-tile__face">
        <Glyph class="lh-tile__glyph" strokeWidth={1.75} />
      </span>
    </span>
  );
}
