/**
 * What the LED board shows: an original, slow loop of 16×16 pixel art. Pure data and functions,
 * no three.js and no canvas, so the sequencing is easy to test. `ledBoard.ts` paints the frames.
 *
 * The loop, about 26 seconds:
 *
 * 1. `monogram`: "LH" with a small light running along the underline;
 * 2. `clock`: the visitor's local time, hours over minutes, with the seconds filling the border
 *    (a 16×16 border has exactly 60 cells);
 * 3. `coffee`: a mug with two wisps of steam rising;
 * 4. `heart`: a heart beating, two quick beats and a pause.
 *
 * A frame is a string of color codes, one per cell, row by row from the top-left; `.` is an
 * unlit LED. Each scene changes frame at most four times a second, so the board repaints rarely.
 */

/** Art size in cells. Boards of another size show it centered (cropped if smaller). */
export const LED_ART_SIZE = 16;

/** LED colors (sRGB) by code. Warm tones from the room's palette, plus a mint accent. */
export const LED_COLORS = {
  /** Amber: text and digits. */
  A: '#ffb84d',
  /** Dim amber: the underline, the saucer. */
  a: '#8a5524',
  /** Warm white: highlights and the running light's head. */
  W: '#fff1d6',
  /** Ember: the heart. */
  R: '#ff644e',
  /** Cream: the mug. */
  C: '#f6dfbb',
  /** Mug shade, on its right side. */
  c: '#c49a6c',
  /** Coffee. */
  K: '#b8652c',
  /** Steam, and its fading tips. */
  S: '#a9bfd6',
  s: '#56677c',
  /** Mint: the current second. */
  G: '#8ff0b0',
  /** Dim mint: the seconds already gone this minute. */
  g: '#2f6b4a',
} as const;

export type LedColorCode = keyof typeof LED_COLORS;

export const LED_OFF = '.';

export type LedSceneId = 'monogram' | 'clock' | 'coffee' | 'heart';

export interface LedScene {
  readonly id: LedSceneId;
  /** Seconds the scene stays on the board. */
  readonly duration: number;
  /** Frame steps per second. The clock steps with the wall clock instead. */
  readonly fps: number;
}

/** The loop, in order. */
export const LED_SCENES: readonly LedScene[] = [
  { id: 'monogram', duration: 7, fps: 4 },
  { id: 'clock', duration: 8, fps: 1 },
  { id: 'coffee', duration: 6, fps: 3 },
  { id: 'heart', duration: 5, fps: 4 },
];

export const LED_LOOP_SECONDS = LED_SCENES.reduce((sum, scene) => sum + scene.duration, 0);

export interface LedFrame {
  /** Identifies the picture: equal keys mean equal cells, so the board skips the repaint. */
  readonly key: string;
  readonly scene: LedSceneId;
  /** `LED_ART_SIZE`² color codes, row by row from the top-left. */
  readonly cells: string;
}

// --- Glyphs -------------------------------------------------------------------------------------

/** A compact 3×5 font for the clock: digits only. `#` is a lit cell. */
export const DIGITS_3X5: Readonly<Record<string, readonly string[]>> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
};

/** The monogram's letters: two-cell strokes, eight rows tall. */
export const MONOGRAM_GLYPHS: Readonly<Record<'L' | 'H', readonly string[]>> = {
  L: ['##...', '##...', '##...', '##...', '##...', '##...', '#####', '#####'],
  H: ['##..##', '##..##', '##..##', '######', '######', '##..##', '##..##', '##..##'],
};

// --- Drawing helpers ----------------------------------------------------------------------------

type Grid = string[];

const blank = (): Grid => new Array<string>(LED_ART_SIZE * LED_ART_SIZE).fill(LED_OFF);

function set(grid: Grid, x: number, y: number, code: string): void {
  if (x < 0 || y < 0 || x >= LED_ART_SIZE || y >= LED_ART_SIZE) return;
  grid[y * LED_ART_SIZE + x] = code;
}

/** Stamps a bitmap: `#` cells take `code`, letters keep their own code, `.` is left alone. */
function stamp(grid: Grid, rows: readonly string[], x: number, y: number, code = 'A'): void {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const cell = row[dx];
      if (cell === undefined || cell === LED_OFF) continue;
      set(grid, x + dx, y + dy, cell === '#' ? code : cell);
    }
  });
}

/** The 60 border cells in clock order: from the top center, clockwise. */
export const BORDER_CELLS: ReadonlyArray<readonly [number, number]> = (() => {
  const n = LED_ART_SIZE;
  const cells: Array<[number, number]> = [];
  for (let x = n / 2; x < n; x++) cells.push([x, 0]);
  for (let y = 1; y < n; y++) cells.push([n - 1, y]);
  for (let x = n - 2; x >= 0; x--) cells.push([x, n - 1]);
  for (let y = n - 2; y >= 0; y--) cells.push([0, y]);
  for (let x = 1; x < n / 2; x++) cells.push([x, 0]);
  return cells;
})();

// --- Scenes -------------------------------------------------------------------------------------

/** The running light under the monogram: it enters after this many steps... */
const COMET_DELAY = 4;
/** ...on this row, between these columns. */
const UNDERLINE = { row: 12, from: 2, to: 13 } as const;

function monogram(step: number): Grid {
  const grid = blank();
  stamp(grid, MONOGRAM_GLYPHS.L, 2, 3);
  stamp(grid, MONOGRAM_GLYPHS.H, 8, 3);
  for (let x = UNDERLINE.from; x <= UNDERLINE.to; x++) set(grid, x, UNDERLINE.row, 'a');
  // A short light runs left to right along the underline once per visit: head, body, tail.
  const head = UNDERLINE.from + step - COMET_DELAY;
  (['W', 'A', 'A'] as const).forEach((code, i) => {
    const x = head - i;
    if (x >= UNDERLINE.from && x <= UNDERLINE.to) set(grid, x, UNDERLINE.row, code);
  });
  return grid;
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

function clock(now: Date): Grid {
  const grid = blank();
  const hours = pad2(now.getHours());
  const minutes = pad2(now.getMinutes());
  const seconds = now.getSeconds();
  // Hours over minutes, each pair eight cells wide and centered.
  [hours, minutes].forEach((pair, line) => {
    const y = line === 0 ? 2 : 9;
    [...pair].forEach((digit, i) => {
      stamp(grid, DIGITS_3X5[digit] ?? DIGITS_3X5['0'] ?? [], 4 + i * 5, y);
    });
  });
  BORDER_CELLS.forEach(([x, y], i) => {
    if (i < seconds) set(grid, x, y, 'g');
    else if (i === seconds) set(grid, x, y, 'G');
  });
  return grid;
}

const MUG = [
  '...KKKKKKKKK....',
  '...CCCCCCCCcCC..',
  '...CCCCCCCCc..C.',
  '...CCCCCCCCc..C.',
  '...CCCCCCCCcCC..',
  '...CCCCCCCCc....',
  '....CCCCCCc.....',
  '..aaaaaaaaaaa...',
];
const MUG_TOP = 7;
/** Steam sways one cell left and right as it rises; the pattern scrolls up one row a frame. */
const STEAM_SWAY = [0, 1, 0, -1];
const STEAM_COLUMNS = [6, 9];
export const STEAM_FRAMES = STEAM_SWAY.length;

function coffee(step: number): Grid {
  const grid = blank();
  stamp(grid, MUG, 0, MUG_TOP);
  const frame = step % STEAM_FRAMES;
  for (let y = 1; y <= 5; y++) {
    const sway = STEAM_SWAY[(y + frame) % STEAM_SWAY.length] ?? 0;
    for (const [i, column] of STEAM_COLUMNS.entries()) {
      // The two wisps rise out of step, and fade at the top.
      const offset = i === 0 ? sway : -sway;
      set(grid, column + offset, y, y <= 2 ? 's' : 'S');
    }
  }
  return grid;
}

const HEART_BIG = [
  '.RRR..RRR.',
  'RWRRRRRRRR',
  'RRRRRRRRRR',
  'RRRRRRRRRR',
  '.RRRRRRRR.',
  '..RRRRRR..',
  '...RRRR...',
  '....RR....',
];
const HEART_SMALL = ['.RR..RR.', 'RWRRRRRR', 'RRRRRRRR', '.RRRRRR.', '..RRRR..', '...RR...'];
/** One beat cycle in steps: two quick beats, then a pause. `true` is the big heart. */
export const HEARTBEAT = [true, false, true, false, false, false] as const;

function heart(step: number): Grid {
  const grid = blank();
  const big = HEARTBEAT[step % HEARTBEAT.length] ?? false;
  if (big) stamp(grid, HEART_BIG, 3, 4);
  else stamp(grid, HEART_SMALL, 4, 5);
  return grid;
}

// --- Sequencing ---------------------------------------------------------------------------------

export interface LedPosition {
  /** Index in `LED_SCENES`. */
  index: number;
  scene: LedScene;
  /** Seconds since the scene started. */
  elapsed: number;
  /** Frame step within the scene. */
  step: number;
}

/** Where the loop is at `time` seconds (any real number; the loop repeats). */
export function ledPositionAt(time: number): LedPosition {
  let t = ((time % LED_LOOP_SECONDS) + LED_LOOP_SECONDS) % LED_LOOP_SECONDS;
  for (const [index, scene] of LED_SCENES.entries()) {
    if (t < scene.duration || index === LED_SCENES.length - 1) {
      return { index, scene, elapsed: t, step: Math.floor(t * scene.fps) };
    }
    t -= scene.duration;
  }
  // Unreachable: the loop above always returns on its last scene.
  throw new Error('LED_SCENES is empty.');
}

/** Seconds from `time` until the next scene starts. Always more than zero. */
export function ledTimeToNextScene(time: number): number {
  const { scene, elapsed } = ledPositionAt(time);
  return scene.duration - elapsed;
}

/** A scene's frame at a given step. `now` sets the clock. */
export function ledSceneFrame(index: number, step: number, now: Date): LedFrame {
  const scene = LED_SCENES[((index % LED_SCENES.length) + LED_SCENES.length) % LED_SCENES.length];
  if (!scene) throw new Error('LED_SCENES is empty.');
  switch (scene.id) {
    case 'monogram': {
      // Before the light enters and after it leaves, every step looks the same.
      const width = UNDERLINE.to - UNDERLINE.from + 3;
      const visible = step >= COMET_DELAY && step < COMET_DELAY + width;
      return frame(scene.id, visible ? step : 0, monogram(visible ? step : 0));
    }
    case 'clock': {
      const key = `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
      return { key: `clock:${key}`, scene: scene.id, cells: clock(now).join('') };
    }
    case 'coffee':
      return frame(scene.id, step % STEAM_FRAMES, coffee(step));
    case 'heart': {
      const big = HEARTBEAT[step % HEARTBEAT.length] ?? false;
      return frame(scene.id, big ? 1 : 0, heart(step));
    }
  }
}

function frame(scene: LedSceneId, variant: number, grid: Grid): LedFrame {
  return { key: `${scene}:${variant}`, scene, cells: grid.join('') };
}

/** The frame the board shows at `time` seconds on the loop. */
export function ledFrameAt(time: number, now: Date): LedFrame {
  const { index, step } = ledPositionAt(time);
  return ledSceneFrame(index, step, now);
}

/** The still frame for reduced motion (and the loop's first frame): the monogram. */
export function ledRestFrame(now: Date): LedFrame {
  return ledSceneFrame(0, 0, now);
}

/**
 * The color code of a board cell, for a board of `columns` × `rows` LEDs: the art sits centered.
 */
export function ledCellAt(
  frame: LedFrame,
  column: number,
  row: number,
  columns: number,
  rows: number,
): string {
  const x = column - Math.floor((columns - LED_ART_SIZE) / 2);
  const y = row - Math.floor((rows - LED_ART_SIZE) / 2);
  if (x < 0 || y < 0 || x >= LED_ART_SIZE || y >= LED_ART_SIZE) return LED_OFF;
  return frame.cells[y * LED_ART_SIZE + x] ?? LED_OFF;
}
