# Room GLB contract (version 1)

The room is one file, `src/room/assets/room.glb`, plus `src/room/assets/room.meta.json`. The
runtime relies only on what this document states, so any GLB that follows it can replace the
current one: today's procedural build, or a GPU-baked export from Blender later.

The types and constants live in [`src/room/contract.ts`](../src/room/contract.ts). The scripts, the
tests and the runtime all import them from there.

## Producing the file

| Command                             | Input                              | Use                                                    |
| ----------------------------------- | ---------------------------------- | ------------------------------------------------------ |
| `pnpm room:build`                   | `assets-src/room/room.manifest.ts` | Realtime room: procedural parts and recolored kit GLBs |
| `pnpm room:optimize <in.glb> [out]` | A GLB exported from Blender        | Baked room (see "Baked GLB from Blender")              |
| `pnpm room:meta [room.glb]`         | An existing GLB                    | Rewrites `room.meta.json` from the file                |

`pnpm room:build` is deterministic: the same manifest always gives the same bytes. It fails when
the contract is broken or a budget is exceeded. `tests/unit/room-contract.test.ts` checks the
committed files again on every `pnpm check`.

## Space and units

- Meters, +Y up, glTF's right-handed axes.
- The room's corner is the origin. The window wall is the plane x = 0, the desk wall the plane
  z = 0 and the floor y = 0. The room extends toward +X and +Z: about 4 × 4 m, with 2.8 m walls.
- Furniture faces +Z, away from the desk wall.
- `room.meta.json` suggests a default camera pose (see below).

## Scene

`scene.extras` must hold:

| Key        | Value                     | Meaning                                                   |
| ---------- | ------------------------- | --------------------------------------------------------- |
| `lighting` | `"realtime"` or `"baked"` | Picks the runtime's lighting mode                         |
| `contract` | `1`                       | This document's version                                   |
| `camera`   | optional                  | `{ position, target, fov }`, overrides the default camera |

## Nodes

- Every node has a name. Names are PascalCase (`^[A-Z][A-Za-z0-9]*$`) and unique in the file.
- Non-interactive geometry is merged into as few meshes as possible. The realtime build has
  `StaticMatte` (everything opaque and lit) and `StaticGlow` (the lamp shade, the PC's power
  light).
- An **interactive node** carries `extras.behavior` and the behavior's parameters. Its origin is
  the pivot and its local axes give the orientation. Its geometry may sit on the node itself or on
  any descendant: the runtime treats the whole subtree as the target and finds the behavior by
  walking up the parents from the object a ray hits.
- In the built files, each interactive node holds no mesh itself. Its mesh sits on a child named
  `<Name>Mesh`, which also carries the transform that undoes vertex quantization. So the
  interactive node keeps a clean pivot (unit scale) that the runtime can rotate, scale and move.
  `pnpm room:build` and `pnpm room:optimize` both create these children.
- Any node may carry `extras.castShadow: true`. The node and its descendants cast shadows when the
  quality tier has a shadow map. Static opaque geometry always casts; everything opaque receives.
- Any interactive node may carry `extras.label`, a short English name for tooltips and screen
  readers.

### Behaviors

A new item that uses an existing behavior needs no runtime code. The runtime checks every
behavior against the table below (`src/room/interaction/extras.ts`): a node with an unknown
behavior, or with a parameter that is missing or of the wrong type, gets no behavior (and a
warning in development) and stays static furniture.

| `behavior`    | Parameters                                  | Nodes today                                                                | Pointer                           | Notes                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `focusScreen` | `width`, `height` (meters)                  | `Screen`                                                                   | interactive                       | Exactly one per file. The display lies in the node's local XY plane and faces local +Z. A click opens the desktop; the camera flight targets it and the desktop's wallpaper is painted on it (see "The screen" below). |
| `pressKey`    | `code` (`KeyboardEvent.code`), `travel` (m) | `KeyControlLeft`, `KeyC`, `KeyV`                                           | interactive                       | The keycap sinks by `travel` along local -Y, on click and on the physical key. `ControlRight` also presses the `ControlLeft` keycap.                                                                                   |
| `hoverScale`  | `scale`                                     | `Mug`, `Succulent`, `ShelfPlant`, `FloorPlant`, `ToyBlock1` to `ToyBlock3` | interactive                       | Uniform scale around the origin, which sits at the base center.                                                                                                                                                        |
| `swivel`      | `maxAngle` (radians)                        | `Chair`                                                                    | solid                             | Swings slowly around local +Y (ambient motion), `maxAngle` either side of the node's rest rotation, so the rest pose is the middle of the swing. The origin is on the seat's vertical axis, at the floor.              |
| `ledBoard`    | `columns`, `rows`                           | `LedScreen`                                                                | interactive                       | A plane facing local +Z; the runtime paints a pixel grid onto its UVs. A click skips to the next scene.                                                                                                                |
| `cloth`       | `columns`, `rows` (grid segments)           | `Curtain`                                                                  | solid                             | Origin at the top center, where it hangs. UV v = 0 is the pinned top edge; pleats bulge toward local +Z.                                                                                                               |
| `toggleMusic` | none                                        | `Radio`                                                                    | interactive, or solid while inert | Opens the music player. Inert (plain furniture) while `features.music` is off or no track is set in `src/content/music.ts`.                                                                                            |
| `backdrop`    | `opening` (optional)                        | `Backdrop`                                                                 | none                              | The view out of the window. See below.                                                                                                                                                                                 |

The pointer column is how the runtime treats rays: `interactive` nodes take hover and clicks,
`solid` ones stop the ray without reacting (the chair hides the keyboard from some angles), and
rays pass through `none`. Static geometry never takes part: only the behaviors' meshes are
raycast.

`backdrop.opening` describes the window the backdrop is seen through, in scene space:
`{ center: [x, y, z], size: [width, height], normal: [x, y, z] }`. The width runs along the wall
and the normal points into the room. The backdrop is a panorama a few meters behind the window,
so from high or far orbit poses it would show beside the cut-away room. The runtime masks it to
this opening with the stencil buffer: an invisible quad over the opening (render order 10)
writes stencil value 1 where it is seen from inside the room, and the backdrop (render order 11)
draws only where the stencil holds 1. Render orders 10 and 11 and stencil value 1 are reserved
for this mask: other objects must not use them. Without `opening` the backdrop is not masked.

The window can also show a photo, which is not part of the GLB: `pnpm backdrop` writes it next to
the room (`backdrop-high.webp`, `backdrop-low.webp`, `backdrop.meta.json`). The `backdrop` behavior
fetches it once the room is up and lays it on a curved surface around the opening's vertical
axis, built from `opening` and the meta, under the backdrop node and named `BackdropPhoto`. It is
masked like the panorama and drawn in the transparent pass with render order -1, before the
curtain; that order is reserved too. Once it has faded in, the GLB's panorama is hidden. Without
`opening` there is no photo, and without the photo files the GLB's panorama stays.

### The screen

The runtime paints the desktop's wallpaper on the `Screen` meshes, so the end of the camera
flight already shows what the desktop fades in with. The texture has the display's aspect (from
`width` and `height`) and uses glTF's UV convention (`flipY = false`), so the screen's UVs must
fill 0..1 with (0, 0) at the top left of the display. The flight stops where the display (`width` ×
`height` meters, centered on the node's origin) covers the viewport. Any GLB, baked or not,
must keep those UVs and extras accurate, or the cut from the room to the desktop shows.

## Realtime GLB (`lighting: "realtime"`)

### Materials

At most 4 materials. The realtime build uses 3, and every color comes from the vertex colors.

| Material | glTF definition                                         | Used by                                         | Suggested runtime material                                             |
| -------- | ------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| `Matte`  | Opaque, base color white, metallic 0, roughness 1       | `StaticMatte`, every interactive prop           | `MeshLambertMaterial({ vertexColors: true, flatShading: true })`       |
| `Glow`   | Opaque, `KHR_materials_unlit`, base color white         | `StaticGlow`, `Screen`, `LedScreen`, `Backdrop` | `MeshBasicMaterial({ vertexColors: true })`; screens swap in a texture |
| `Sheer`  | `BLEND`, double-sided, base color white with alpha 0.72 | `Curtain`                                       | The cloth shader (vertex color times alpha)                            |

### Vertex data

- `COLOR_0` is on every primitive: linear RGB, already including the palette color and a fake
  ambient occlusion (darker where the floor meets the walls, at the base of furniture and deep
  under the desk). It is stored as normalized unsigned bytes.
- There is no `NORMAL` attribute: the room is flat-shaded, and glTF loaders compute flat normals
  when normals are missing. three.js's `GLTFLoader` turns on `flatShading` by itself in that case.
- `TEXCOORD_0` exists only on `Screen`, `LedScreen` and `Curtain`, in glTF convention: (0, 0) is
  the top-left of the image and v grows downward. Runtime textures (`CanvasTexture`) must set
  `flipY = false` to match.
- Positions, UVs and colors are quantized (`KHR_mesh_quantization`) and compressed
  (`EXT_meshopt_compression`). The loader needs `MeshoptDecoder`.
- `Screen` and `LedScreen` carry a placeholder gradient in their vertex colors. The runtime
  replaces it with its own textures (the wallpaper, the LED grid); it shows only where Canvas 2D
  is unavailable.

## Baked GLB from Blender (`lighting: "baked"`)

The baked room is modeled after the realtime one and exported from Blender. The full bake guide
is [`docs/bake-gpu.md`](bake-gpu.md). For the contract:

- Each baked material carries the bake (diffuse color times light) in `baseColorTexture` on
  `TEXCOORD_0`. The runtime renders baked materials unlit (`MeshBasicMaterial` with that map).
- Baked meshes have `TEXCOORD_0` and no `COLOR_0`. `BakedLighting` keeps vertex colors, so they
  would multiply into the texture and darken the bake a second time.
- The screen, LED board, curtain and backdrop keep the realtime rules above: unlit (`Glow`) or
  shader driven (`Sheer`), with their vertex colors and 0..1 UVs. The `Screen` keeps its `width`
  and `height` extras (see "The screen").
- Material names are free, but the scene budgets are the same. The file size limit is 1.5 MB.

`tests/unit/room-contract.test.ts` applies these rules when `scene.extras.lighting` is
`"baked"`, and the realtime ones otherwise.

### Custom Properties

Enable **Include › Custom Properties** in the glTF exporter. Object custom properties become node
`extras`, and scene custom properties become `scene.extras`.

| Where                 | Custom Property                         | Type                     | Example                                                           |
| --------------------- | --------------------------------------- | ------------------------ | ----------------------------------------------------------------- |
| Scene                 | `lighting`                              | String                   | `baked`                                                           |
| Scene                 | `contract`                              | Integer                  | `1`                                                               |
| Scene (optional)      | `camera`                                | Group                    | `position`, `target` (float arrays of 3), `fov` (float)           |
| Interactive object    | `behavior`                              | String                   | `swivel`                                                          |
| Interactive object    | The behavior's parameters (table above) | Float, Integer or String | `maxAngle = 0.22`, `code = "KeyC"`, `travel = 0.0035`             |
| Backdrop object       | `opening`                               | Group                    | `center`, `normal` (float arrays of 3), `size` (float array of 2) |
| Any object (optional) | `label`                                 | String                   | `Chair`                                                           |
| Any object (optional) | `castShadow`                            | Boolean                  | `True`                                                            |

Group properties are easiest to set from Blender's Python console, for example
`bpy.data.objects["Backdrop"]["opening"] = {"center": [0, 1.6, 1.55], "size": [1.8, 1.3], "normal": [1, 0, 0]}`.
Arrays are in glTF axes, as listed in this document.

### Modeling rules

- **Axes.** Blender is Z-up; the exporter's **+Y Up** option converts. A glTF point (x, y, z) is the
  Blender point (x, -z, y). So the window wall is Blender's plane x = 0, the desk wall the plane
  y = 0, and the room extends toward Blender's +X and -Y.
- **Names.** Object names become node names: PascalCase and unique. Watch for Blender's `.001`
  suffixes.
- **Pivots.** An interactive object's origin is its pivot. Set it where the behavior needs it (the
  chair's seat axis at the floor, a plant's base center, the curtain's top center). Child objects
  move with it.
- **Screens.** The screen, LED board and curtain are UV-unwrapped to fill 0..1. Blender's UVs are
  v-up, and the exporter flips them to glTF's convention.
- **Export.** glTF Binary, +Y Up, Apply Modifiers, Custom Properties on, Compression off.
  `pnpm room:optimize` handles compression, WebP textures and the `<Name>Mesh` children.

Then run `pnpm room:optimize path/to/export.glb`. It writes `src/room/assets/room.glb` and its
meta file, and refuses a file that breaks the contract.

## `room.meta.json`

Written next to the GLB by every room script. The loader measures download progress against
`bytes`.

| Key         | Meaning                                                   |
| ----------- | --------------------------------------------------------- |
| `bytes`     | Size of `room.glb`                                        |
| `triangles` | Triangles the scene renders                               |
| `materials` | Materials in the file                                     |
| `drawCalls` | Primitives the scene renders (one draw call each)         |
| `lighting`  | Copy of `scene.extras.lighting`                           |
| `contract`  | Copy of `scene.extras.contract`                           |
| `camera`    | Suggested default pose: `position`, `target`, `fov` (deg) |

The camera comes from `scene.extras.camera` when the GLB has one, else from
`assets-src/room/camera.ts`.

## Budgets

| Metric     | Realtime | Baked  |
| ---------- | -------- | ------ |
| File size  | 350 KB   | 1.5 MB |
| Triangles  | 60k      | 60k    |
| Materials  | 4        | 4      |
| Draw calls | 40       | 40     |

## Changing the room

Edit `assets-src/room/room.manifest.ts`: each item names a source (a kit model with palette
colors, or a generator from `assets-src/room/generators/`), a position and, for interactive
items, the behavior extras. Colors come from `assets-src/room/palette.ts`. Run `pnpm room:build`
and commit the GLB and the meta file together. Kit models must be copied from the raw download in
`assets-src/vendor/_inbox/` into `assets-src/vendor/kenney-furniture-kit/` and listed in
`CREDITS.md`.
