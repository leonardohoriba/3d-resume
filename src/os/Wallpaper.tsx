import { useEffect, useRef } from 'preact/hooks';
import { paintWallpaper } from '../app/wallpaper';
import { useOS } from './context';

/** Larger canvases cost memory for no visible gain on a soft, faceted picture. */
const MAX_CANVAS_SIDE = 2560;
const RESIZE_DEBOUNCE_MS = 150;

/**
 * The wallpaper canvas, sized to the viewport. It repaints when the theme changes and, debounced,
 * when the viewport is resized; between the two, CSS stretches the last picture.
 */
export function Wallpaper() {
  const { settings, lowQuality } = useOS();
  const theme = settings.resolvedTheme.value;
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const paint = () => {
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        lowQuality ? 1 : 2,
        MAX_CANVAS_SIDE / Math.max(width, height),
      );
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) paintWallpaper(ctx, pixelWidth, pixelHeight, theme);
    };

    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(paint, RESIZE_DEBOUNCE_MS);
    };

    paint();
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [theme, lowQuality]);

  return (
    <div class="lh-wallpaper" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
