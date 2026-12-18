/**
 * The canvas size in CSS pixels and the device pixel ratio. Calls `onChange` when either changes:
 * a resize, a rotation, a browser zoom, or the window moving to a screen with another density.
 */

export interface Size {
  width: number;
  height: number;
  devicePixelRatio: number;
}

export class Sizes implements Size {
  width = 1;
  height = 1;
  devicePixelRatio = 1;

  private readonly element: HTMLElement;
  private readonly onChange: (size: Size) => void;
  private readonly observer: ResizeObserver | null;
  private densityQuery: MediaQueryList | null = null;

  constructor(element: HTMLElement, onChange: (size: Size) => void) {
    this.element = element;
    this.onChange = onChange;
    this.read();
    this.observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.update()) : null;
    this.observer?.observe(element);
    globalThis.addEventListener('resize', this.update);
    this.watchDensity();
  }

  dispose(): void {
    this.observer?.disconnect();
    globalThis.removeEventListener('resize', this.update);
    this.densityQuery?.removeEventListener('change', this.onDensity);
  }

  private read(): boolean {
    const width = Math.max(1, this.element.clientWidth || globalThis.innerWidth || 1);
    const height = Math.max(1, this.element.clientHeight || globalThis.innerHeight || 1);
    const devicePixelRatio = globalThis.devicePixelRatio || 1;
    const changed =
      width !== this.width || height !== this.height || devicePixelRatio !== this.devicePixelRatio;
    this.width = width;
    this.height = height;
    this.devicePixelRatio = devicePixelRatio;
    return changed;
  }

  private readonly update = (): void => {
    if (this.read()) this.onChange(this);
  };

  /** A `resolution` media query fires when the density changes; it then watches the new one. */
  private watchDensity(): void {
    if (typeof globalThis.matchMedia !== 'function') return;
    this.densityQuery?.removeEventListener('change', this.onDensity);
    this.densityQuery = globalThis.matchMedia(`(resolution: ${this.devicePixelRatio}dppx)`);
    this.densityQuery.addEventListener('change', this.onDensity);
  }

  private readonly onDensity = (): void => {
    this.update();
    this.watchDensity();
  };
}
