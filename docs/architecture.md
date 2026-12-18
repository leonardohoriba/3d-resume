# Architecture

How the site fits together, for a new contributor. The rules and commands are in
[`CLAUDE.md`](../CLAUDE.md); the room file format is in [`room-contract.md`](room-contract.md).

The site is static: one HTML page with a 3D room (three.js) and a desktop UI (Preact), plus a
plain `/resume/` page generated at build time. There is no backend.

## Chunks

```
index.html ─ hero, "Open computer", loader, #os-root (static HTML, no script needed to paint)
  └─ entry chunk: src/main.ts (styles, loader, shell, state, settings, quality detection)
       ├─ room.glb                  fetched by the entry, alongside the room chunk
       ├─ import('./room')          room chunk: three.js and src/room
       │    ├─ ?e2e   → debug/testHook.ts
       │    └─ #debug → debug/DebugPanel.ts → lil-gui
       ├─ import('../os')           desktop chunk: Preact and src/os
       │    └─ one chunk per app (About, Experience, Projects, Skills, Resume, Contact, Terminal)
       └─ import('./musicPlayer')   music player, only while music is on
```

## The page and the hero

`index.html` holds the hero (greeting and headline, with a small "Open computer" button in the
top-right corner), the loader and an empty
`#os-root`. The hero is the largest contentful paint and is plain HTML and CSS, painted before
any script runs. The build inlines the entry stylesheet into the page (see "Static pages" below),
so the first paint waits for no other request. `index.html` preloads the Nunito font the hero
uses, and until it arrives the text uses a metric-matched local fallback, so the swap moves
nothing (cumulative layout shift 0 on both pages).

`src/main.ts` is the whole entry chunk's logic. It detects the quality tier, creates the loader
and the shell (`src/hud/shell.ts`), and, if the browser can create a WebGL2 context, starts the
room with a dynamic `import()`. `<html data-room>` tells the CSS where the room is: `loading`,
`ready` (the canvas fades in) or `unavailable`.

**The fallback.** When the room cannot run (no WebGL2, or the context is lost) a still of the room
takes the canvas's place: a `<picture>` in `index.html` with `public/poster.webp` (landscape) and
`public/poster-portrait.webp` (portrait), rendered from our own room by `pnpm poster`
(`scripts/capture-poster.ts`). It is hidden unless `data-room="unavailable"` and its image is
`loading="lazy"`, so a normal visit never downloads it. A short note shows as a pill at the top,
and the desktop still works.

## The room

### Loading

The entry starts `fetch(room.glb)` before importing the room chunk, so both download together.
`createRoom(canvas, options)` (`src/room/index.ts`) reports three loading stages to the loader:
`engine` (the chunk is here), `assets` (GLB bytes read from the stream, measured against
`room.meta.json`'s `bytes`) and `compile` (parsing, material setup, shader compilation with
`compileAsync`). `ready` resolves once the first frame is drawn.

### RoomContext

`createRoomContext` builds everything one room owns and passes it explicitly; there are no
singletons. `RoomContext` holds the scene, the `RendererSystem`, the `CameraRig`, the `Ticker`,
`Sizes`, the `AudioManager`, `AmbientMotion`, the callbacks to the page (`onScreenActivate`,
`onScreenHover`, `onMusicToggle`), and, once loaded, the room's root, its lighting mode, its
behaviors and the `InteractionManager`. `disposeRoomContext` releases all of it.

`createRoom` returns a `RoomHandle`: `ready`, `flyToScreen()`, `flyToOrbit()`,
`setPaused(paused)` and `dispose()`.

### The render loop

The `Ticker` (`src/room/core/Ticker.ts`) renders on demand. Nothing is drawn unless something
asks:

- `ticker.requestFrame()` asks for one frame (the camera moved, the window resized, a texture
  changed);
- `ticker.add(updater)` registers work that runs every frame and returns `true` while it still
  needs frames (orbit damping, a key press, a flight);
- `ambient.add(animation)` (`AmbientMotion`) registers motion nobody asked for: the chair's sway,
  the curtain, the LED board, the skyline windows. While any runs, the room renders
  continuously. Under `prefers-reduced-motion` every ambient animation goes back to its rest pose
  and rendering returns to on-demand.

On the low tier, frames that only ambient motion needs are capped at 30 fps; frames anything
else asks for are never capped. The loop stops while the tab is hidden and while the desktop is
open (`setPaused(true)`).

The `RendererSystem` caps the device pixel ratio (2 on desktop, 1.5 on touch devices) and steps
it down by 0.25 when 30 consecutive frames average more than 22 ms, never below 1. Tone mapping
is off: every color is a palette color and unlit surfaces must show it exactly. A lost WebGL
context stops the room and the page shows its fallback.

### Quality tiers

`src/room/core/quality.ts` runs in the entry, before three.js loads. A touch-first device whose
screen's shorter side is under 768 px gets the **low** tier, and so does a machine that reports
fewer than 4 cores or less than 4 GB of memory; everything else gets **high**. `?tier=low` or
`?tier=high` overrides the detection.

|                              | High                | Low             |
| ---------------------------- | ------------------- | --------------- |
| Antialiasing                 | yes                 | no              |
| Shadow map                   | one, 2048 px        | none            |
| Ambient-only frames          | every display frame | at most 30 fps  |
| Screen texture's longer side | at most 3072 px     | at most 2048 px |
| Desktop surfaces             | glass               | solid           |

The pixel ratio cap follows the pointer, not the tier: 1.5 on a touch-first device, 2 otherwise.

### The camera

`CameraRig` orbits the room's suggested pose with damping and no panning, inside limits that keep
every edge of the view inside the room (`ORBIT_LIMITS`; wider than 16:9, the largest distance
shrinks). In portrait the camera backs off until 1.8 m fit across the target, up to 1.6 times the
landscape distance (`PORTRAIT_FIT`), and a lens shift moves the room clear of the hero
(`FRAME_SHIFT`: 0.07 to the right in landscape, 0.14 up in portrait). Those values were tuned by
painting everything outside the room magenta at every corner and edge of the limits;
`pnpm review:shots` checks 19 portrait poses at 390×844 and 412×915.

The flight into the screen lasts 1.2 s from any landscape orbit and grows in proportion from the
farther portrait orbits, up to 1.6 s (`FLIGHT`, `flightDuration`), eased with `power3InOut`.

### Input and behaviors

The GLB marks interactive nodes with `extras.behavior` (see the contract). At load,
`createBehaviors` (`src/room/behaviors/index.ts`) parses each node's extras
(`src/room/interaction/extras.ts`, which rejects unknown behaviors and parameters of the wrong
type) and calls that behavior's factory. A factory gets the node and a `BehaviorContext` (the
ticker, ambient motion, the audio, the callbacks, the feature flags, the tier and a way to redraw
shadows) and returns a `Behavior`: its pointer role, optional `onHoverEnter`, `onHoverLeave`,
`onClick`, `onKey` and `inspect`, and `dispose`.

The `InteractionManager` routes input to them:

- one passive `pointermove` listener records where the pointer is; the raycast runs in the next
  animation frame, at most once per frame, and only if the pointer or the camera moved;
- rays test the behaviors' meshes only. A hit resolves to its behavior by walking up the parents.
  `interactive` behaviors take hover and clicks, `solid` ones stop the ray, `none` are skipped;
- a press that travels 6 px or more is an orbit drag, not a click. A touch never hovers;
- key events reach `onKey` only while the app phase is `room`, without repeats and not while
  typing in a field.

### Lighting

`scene.extras.lighting` picks the mode (`src/room/lighting/`):

- **Realtime**: a hemisphere light, a little ambient fill and a low sun through the window.
  Materials become flat-shaded `MeshLambertMaterial` (unlit `Glow` stays `MeshBasicMaterial`),
  colored by the vertex colors, which carry the palette and a fake ambient occlusion. On the high
  tier the sun casts one shadow map that is not redrawn every frame: it renders after load and
  then only when a behavior asks. A hovered prop asks once it settles. The swaying chair asks at a
  throttled rate: when it has turned about 0.9° since the last draw, and at most 15 times a
  second.
- **Baked**: every material becomes an unlit `MeshBasicMaterial` that keeps its texture and
  vertex colors, with no lights and no shadow map. This is the mode for the GPU bake
  ([`bake-gpu.md`](bake-gpu.md)).

The view out of the window (`backdrop`) is a panorama behind the window wall. A stencil mask
limits it to the window opening, so it never shows beside the cut-away room from high or far
camera poses.

A photo can stand in for the panorama: `pnpm backdrop` prepares it (cropped, graded toward the
room's light, its top and bottom faded to plain sky and haze) in two sizes, and a meta file that
places it on a slice of a cylinder around the window's axis, wide enough for every orbit pose.
`src/room/core/backdropPhoto.ts` finds the file for the quality tier (none under Save-Data), and
the behavior fetches it after the room is interactive, so it is outside the "until interactive"
budget. It fades in over 0.8 s (at once under reduced motion), then the procedural panorama is
hidden. The curved surface keeps the photo from flattening in oblique views and gives the
parallax of a real view. If the photo fails, the panorama stays.

### Audio

`AudioManager` creates its `AudioContext` on the first user gesture, as browsers require. The
effects ("pop" for keys and the LED board, "whoosh" for the camera flights) are synthesized with
Web Audio, so there are no audio files. It reads the visitor's mute setting on every play and is a
silent no-op without Web Audio.

The radio's music player is separate: `src/hud/music.ts` loads `src/hud/musicPlayer.ts` (its
own chunk) on the first click, only while `features.music` is on and a track is set in
`src/content/music.ts`.

## Room ↔ desktop transition

The shell (`src/hud/shell.ts`) runs the way between the room and the desktop. It registers the
`enter` and `exit` handlers of the state machine and mirrors the phase in
`<html data-app-phase>`, which `src/hud/hud.css` reads: the hero and the loader fade out from
`entering`, the canvas hides in `os`, and both show again from `exiting`.

```
"Open computer", a click on the 3D screen, or a #/desktop link
  navigation.open()     pushes #/desktop (a deep link: navigation.start())
  state: room → entering
  shell.enter(app)
    ├─ room.flyToScreen()          1.2 to 1.6 s, with a whoosh; skipped without a ready room
    └─ import('../os'), mountOS()  hidden; then the app's code starts loading
    os.show(app)                   the desktop fades in over the screen (250 ms)
    room.setPaused(true)           the room stops rendering
  state: entering → os

"Exit", "Exit to room", the Terminal's `exit`, or the browser's Back
  navigation.exit()     history.back() or a replaced URL (see below);
                        Back itself reaches navigation through the router (popstate)
  state: os → exiting
  shell.exit()
    room.setPaused(false)          draws a frame before the desktop uncovers it
    os.hide()                      the desktop fades out; focus returns where it was
    room.flyToOrbit()              back to the exact orbit pose the camera left
  state: exiting → room
```

- **No visible cut.** The 3D screen already shows the desktop's wallpaper
  (`src/room/core/ScreenWallpaper.ts`): `paintWallpaper` on a `CanvasTexture` with the display's
  aspect, in the current theme. The flight ends where the display covers the viewport, and the
  texture puts the wallpaper exactly where the desktop will paint it over that viewport, so the
  desktop fades in over the same picture. `pnpm review:shots` compares the flight's last frame
  with the desktop and fails if they differ.
- **Texture size.** The texture gets one texel per device pixel where the display covers the
  view at the end of the flight (viewport × pixel ratio), up to 3072 px on its longer side on the
  high tier and 2048 px on the low one. Its height rounds up to steps of 64 px, so a phone's
  address bar sliding in and out does not resize it. It is sized at load and again before each
  flight, and reallocated only when the size changes.
- **Preloading.** The desktop chunk loads once the page is idle (after the room is ready or known
  to be unavailable), or earlier when the pointer or the focus reaches "Open computer", or the
  pointer enters the 3D screen (`RoomCallbacks.onScreenHover`). During the flight the desktop
  also starts loading the app it will open.
- **History.** Opening the desktop from the room adds a history entry, so Back leaves the desktop
  and Forward opens it again. Exit goes back when the room is the entry behind; after a deep link
  nothing of the site's is behind, so Exit replaces the URL instead of leaving the site. Switching
  apps inside the desktop replaces the entry. A URL change during a transition waits for it to
  end, then the state follows.
- **History layers.** In the compact layout, a detail view that replaces a list (a company in
  Experience, a project in Projects) calls `useBackLayer` (`src/os/apps/common.tsx`), which asks
  `navigation.pushLayer(close)` for an entry with the same URL. Back then closes the view, and the
  next Back leaves the desktop. Closing the view another way drops its entry; switching apps
  closes the layers; Exit drops them all with one `history.go(-n)` before leaving, so the room
  stays right behind. Known gap: Forward onto the entry of a view that has since closed reopens
  nothing.
- **Without a ready room** (no WebGL2, a lost context, or a room still loading) there is no
  flight: the desktop simply fades in. A room that finishes loading behind it stays paused.
- **Reduced motion**: the camera does not fly; the desktop only fades.
- **Failure**: if the desktop's code cannot load, the camera flies back, the state rolls back to
  the room and the URL is replaced with the room's.

## The desktop

`src/os/index.tsx` is the desktop chunk's entry. `mountOS(container, options)` renders the
desktop into a fixed, fullscreen `.lh-os` element (no iframe) and returns an `OSHandle`:
`show(appId?)` and `hide()` (fades that resolve when done), `open(appId)`, `preload(appId?)`,
`visible` and `unmount()`. The root carries `data-theme`, `data-layout` (`compact` below 768 px
wide) and `data-quality` (`low` swaps the glass for solid surfaces).

Back to front, `Desktop` draws the wallpaper (`paintWallpaper` on a canvas), the welcome note and
desktop icons, the windows, the "About this site" panel, the dock and the menu bar. Components
share an `OSContext` (`useOS()`): the window manager, the settings, the layout and actions such
as `openApp` and `exit`.

- **Window manager** (`src/os/wm/store.ts`): plain signals, no DOM. One window per app; the array
  order is the z-order; focus is explicit. Actions: `open`, `close`, `focus`, `blur`, `move`,
  `resize`, `minimize`, `toggleMaximize`, `clampAll` and a few bulk ones. `geometry.ts` holds the
  pure layout math. Dragging writes `transform` straight to the element and commits the bounds
  once, on `pointerup`.
- **Apps** (`src/os/apps/registry.ts`): each app has a title, an icon, tile colors, a window size
  and a `load()` that imports its module, a chunk of its own with its own stylesheet
  (`styles/apps-<name>.css`). `AppHost` loads it on first open, shows a loading state, and
  contains errors so one broken app cannot take the desktop down. `common.tsx` holds the pieces
  the content apps share. The Terminal (`apps/terminal/`) has a pure command engine that reads
  `src/content`.
- **First visit**: the About window opens by itself the first time a browser opens the desktop
  (`firstVisit.ts`).

### The compact layout

Below 768 px wide (`src/os/viewport.ts`) the desktop switches to `data-layout="compact"`:

- one window at a time fills the space between the menu bar and the dock, which becomes a bottom
  bar; windows do not drag or resize;
- the menu bar is 48 px tall plus the top safe area, and keeps the site menu (the monogram), the
  clock and "Exit". The site menu holds the theme and sound settings, whose buttons do not fit;
- every touch target is at least 44 px; the menu bar, the windows, the dock and the desktop stay
  inside the safe-area insets; `touch-action: manipulation` drops the double-tap zoom (pinch zoom
  stays);
- the on-screen keyboard: `index.html` asks for `interactive-widget=resizes-content`, so Chromium
  and Firefox on Android shrink the layout. Safari on iOS does not, so `viewport.ts` measures how
  much of the layout the `visualViewport` leaves out, and the window ends above the keyboard
  (`--os-keyboard`).

## App state, URL and settings

- **State machine** (`src/app/state.ts`): `loading → room → entering → os → exiting → room`,
  with plain signals. A failed transition rolls back. The shell registers what each transition
  does.
- **Router** (`src/app/router.ts`): `#/desktop` opens the desktop, `#/desktop/<app>` an app;
  anything else is the room. An unknown app id still opens the desktop.
- **Navigation** (`src/app/navigation.ts`) keeps the URL and the state machine in step, one
  transition at a time.
- **Settings** (`src/app/settings.ts`): theme (`light`, `dark`, `auto`) and mute, kept in
  `localStorage` when it is reachable, plus the system's reduced-motion preference.
- **Feature flags** (`src/app/features.ts`): `music` (off until a CC0 track is chosen) and
  `terminal`.

## Content and the static resume

`src/content/` holds everything the site says, as typed data: profile, experience, education,
projects, skills, the music track and every UI label (`ui-strings.ts`). See
[`content-guide.md`](content-guide.md).

### Static pages

`pnpm build` runs `vite build`, then `scripts/build-static-pages.ts`, which works on `dist/`:

- **`/resume/`**: renders `src/pages/ResumePage.tsx` to `dist/resume/index.html`, plain HTML
  with no JavaScript. Its CSS is inlined, with the Inter `@font-face` and the Inter fallback faces
  from `src/styles/font-fallbacks.css`.
- **`index.html`**: inlines the entry stylesheet in a `<style>` and keeps the original `<link>`
  right after it, `disabled`: a disabled stylesheet is neither fetched nor applied, and Vite's
  preload helper, which lazy chunks call with the entry stylesheet among their dependencies,
  finds the link and does not fetch the file again. It also adds the social tags, a JSON-LD
  `Person` and a `<noscript>` link to `/resume/`, which takes the place of "Open computer"
  without JavaScript.
- **Heads**: both pages get the icon links (`favicon-32.png`, `favicon.svg`, `site.webmanifest`;
  `index.html` carries them by hand) and the Open Graph and Twitter tags
  (`scripts/lib/head.ts`).
- **`SITE_URL`**: there is no domain yet. Without `SITE_URL` the build skips `sitemap.xml`, the
  canonical links, `og:url` and `og:image`, and the Twitter card is `summary`. With it, the
  social card is linked with its type, size and alt text, and the card becomes
  `summary_large_image`, after a check that `dist/og.png` matches `OG_IMAGE` in
  `src/app/site.ts`.
- **Crawlers**: `robots.txt` always; `sitemap.xml` with `SITE_URL`.
- **No phone numbers**: it refuses to write a page that contains one.

## Asset pipeline

- **The room**: `assets-src/room/room.manifest.ts` lists every item, either a recolored model
  from the Kenney Furniture Kit (`assets-src/vendor/`) or a procedural generator
  (`assets-src/room/generators/`). `pnpm room:build` builds `src/room/assets/room.glb` and
  `room.meta.json` with gltf-transform: palette colors and fake ambient occlusion in the vertex
  colors, static meshes merged per material, meshopt compression, the contract and the budgets
  checked. The output is deterministic and committed. The GPU bake goes through
  `pnpm room:export-for-blender`, Blender, then `pnpm room:optimize`.
- **Fonts**: Inter and Nunito come from `@fontsource-variable` through `src/styles/fonts.css`,
  latin subset only, and Vite emits them as hashed files. `src/styles/font-fallbacks.css`
  declares "Inter Fallback" and "Nunito Fallback": local Arial, Liberation Sans or Arimo with
  `size-adjust` and ascent, descent and line-gap overrides taken from the web fonts. They
  download nothing, and the swap to the web font shifts no layout. Font stacks read
  `"X Variable", "X", "X Fallback", Arial, sans-serif`.
- **Rendered images**, committed in `public/`: `pnpm poster` (the fallback stills), `pnpm og`
  (the 1200×630 social card) and `pnpm icons` (the favicon PNGs and `site.webmanifest`, from
  `public/favicon.svg`). The first two render our own room in headless Chromium, from a
  production build served by `vite preview`.
- **Everything else is code**: the icons are tree-shaken from `lucide-preact`, the wallpaper is
  painted with Canvas 2D (`src/app/wallpaper.ts`), the sounds are synthesized, the LED board is
  drawn on a canvas.
- **Resume PDF**: the Resume app and `/resume/` link to the PDF when `profile.resumeUrl` is set.

## Budgets

The numbers are in [`CLAUDE.md`](../CLAUDE.md#performance-budgets). Three checks enforce them:

- `pnpm budget` measures a build through Vite's manifest: the entry, room and desktop chunks
  (each with its static imports, gzipped), the fonts of each view, `room.glb`, the total until
  the room is interactive, and the scene numbers from `room.meta.json`;
- `tests/unit/room-contract.test.ts` checks the committed GLB's size, triangles, materials and
  draw calls for its lighting mode, on every `pnpm check`;
- `pnpm review:shots` checks the draw calls and triangles the browser actually renders.

Since the build inlines the entry CSS into `index.html`, `pnpm budget`'s "until interactive"
total counts it twice (in the HTML and as the stylesheet file), about 2.6 KB too high.

`e2e/layout-shift.spec.ts` holds cumulative layout shift near zero (≤ 0.001) on both pages,
and `e2e/a11y.spec.ts` runs axe in every state a visitor can reach. Lighthouse scores are in
[`lighthouse.md`](lighthouse.md).
