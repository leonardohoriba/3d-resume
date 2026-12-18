/**
 * The room's palette: warm, soft and a little sunny, like late afternoon light in a small study.
 * Every color in the room comes from here; kit models are recolored with these names too.
 *
 * Values are sRGB hex, as a designer picks them. The build converts them to linear RGB before
 * baking them into vertex colors (glTF `COLOR_0` is linear).
 *
 * Rules of thumb:
 * - Surfaces are mid-to-light and slightly desaturated, so lighting and fake AO read well.
 * - Accents (terracotta, mustard, sage, cornflower) appear in small doses, never on big planes.
 * - Darks are warm charcoal, never pure black, so the flat-shaded facets still show.
 */
export const palette = {
  // Room shell
  wall: '#efe1cc', // oat plaster
  wallTop: '#f5ebdc', // the same plaster where the light reaches higher up
  wallCut: '#cdb597', // cut edges on top of the walls and around the floor slab
  trim: '#fbf5ea', // baseboards, window casing and sashes
  plankA: '#d9a66b', // honey floorboards, three tones mixed at random
  plankB: '#cf9a5e',
  plankC: '#e0b07a',
  slab: '#b98a58', // floor slab edge

  // Furniture wood
  wood: '#cd8c4e', // toasted maple: desk and hutch
  woodShade: '#b2723c', // drawer front, inner panels
  woodLight: '#dea064', // edges that catch the light

  // Neutrals
  charcoal: '#3a3740', // monitor, chair, keyboard case
  graphite: '#55525c', // secondary dark parts
  steel: '#9a9fa6', // small metal parts
  brass: '#c9a35b', // lamp stem, handles
  cream: '#f3e8d4', // keycaps, PC case, paper
  paper: '#fbf7ee',
  coffee: '#5b3a26',

  // Accents
  terracotta: '#d6704b',
  rust: '#b75b3a',
  mustard: '#e5b24c',
  sage: '#93b78c',
  leaf: '#5f9d58',
  leafDeep: '#437c46',
  cornflower: '#7f9fd0',
  blush: '#eba59c',
  plum: '#8c6c9c',
  cardboard: '#c99b63',
  cardboardShade: '#a97f4c',

  // Light sources (unlit material)
  lampGlow: '#ffe6a8',
  powerLed: '#8ff0b0',
  screenTop: '#8fb3e8', // placeholder wallpaper until the runtime paints the screen
  screenBottom: '#e9b8c8',
  ledOff: '#22252d',

  // Outside the window (unlit backdrop)
  skyHigh: '#9cc0e6',
  skyMid: '#cfe0ef',
  skyHaze: '#f6dcc0',
  cityFar: '#c4cedc',
  cityMid: '#a5b3c8',
  cityNear: '#8495b0',
  cityWindow: '#fff0c2',
} as const;

export type PaletteColor = keyof typeof palette;
