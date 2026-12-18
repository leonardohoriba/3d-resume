# CLAUDE.md

Guidance for agents and contributors working in this repository.

## Purpose

`3d-resume` is Leonardo Horiba's personal website. The home page is a low-poly, cartoon-style 3D
room the visitor can orbit (three.js). Clicking the computer, or the "Open computer" button, flies the
camera into the monitor and opens a fullscreen desktop UI with translucent glass (Preact). The
content lives there: About, Experience, Projects, Skills, Resume and Contact. An "Exit" button in
the top bar returns to the room. The site must be fast: the budgets below are part of the product.

Progress and pending work are tracked in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Hard rules

1. **Never reference the site's visual inspirations.** No site names, URLs or author names in
   code, comments, docs, commit messages, package names or asset names. Never add "inspired by"
   or design-credit text. `CREDITS.md` lists third-party assets only.
2. **Only original or CC0, OFL, MIT, ISC or Apache-licensed assets.** No Apple trademarks: no
   Apple logo, no SF Pro or New York fonts, no Apple icons or wallpapers, and no "macOS" or
   "Finder" in UI text. No characters, no brands, no copyrighted music. Font stacks must not use
   `system-ui`, `-apple-system` or `ui-rounded`, which resolve to vendor fonts on some platforms.
3. **Every third-party asset must be added to `CREDITS.md`** (asset, source, license, files) in
   the same change that brings it in.
4. **English only**: code, comments, docs, commit messages and all UI text. No i18n.
5. **Conventional commits** (`feat:`, `fix:`, `refactor:`, `style:`, `test:`, `chore:`).
6. **Performance budgets are part of the product.** A change that breaks one is a bug.
7. **Keep the private CV outside the project.** Set `profile.resumeUrl` to the public HTTPS link
   once the updated resume is available.
8. **Content comes from the CV.** Personal facts that are not in the CV are marked
   `TODO(content)`, never invented. Pages show the e-mail address but never the phone number.

## Commands

Node comes from fnm. A non-interactive shell does not load `~/.bashrc`, so load it first:

```sh
export PATH="$HOME/.local/share/fnm:$PATH"; eval "$(fnm env --shell bash)"
```

| Command                                        | What it does                                                                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                     | Vite dev server at `http://localhost:5173`                                                                             |
| `pnpm build`                                   | Production build into `dist/`, plus `/resume/` and crawler files (`SITE_URL`)                                          |
| `pnpm preview`                                 | Serves `dist/` at `http://127.0.0.1:4173`                                                                              |
| `pnpm typecheck`                               | `tsc --noEmit` (TypeScript 7)                                                                                          |
| `pnpm lint`                                    | Biome: lint, format check and import order                                                                             |
| `pnpm format`                                  | Biome: format and apply safe fixes                                                                                     |
| `pnpm test`                                    | Vitest unit tests (happy-dom)                                                                                          |
| `pnpm e2e`                                     | Playwright, `desktop` and `mobile` projects; builds and serves `dist/` itself                                          |
| `pnpm check`                                   | `typecheck` + `lint` + `test`. Run it before every commit.                                                             |
| `pnpm review:shots`                            | `e2e/review.spec.ts` in the `desktop` project (see below)                                                              |
| `pnpm budget [--dist <dir>] [--allow-missing]` | Checks a build against the budgets below. Run `pnpm build` first.                                                      |
| `pnpm room:build`                              | Builds `src/room/assets/room.glb` and `room.meta.json` from the room manifest                                          |
| `pnpm room:optimize <in.glb> [out.glb]`        | Optimizes a GLB exported from Blender (baked lighting) and rewrites the meta                                           |
| `pnpm room:meta [room.glb]`                    | Rewrites `room.meta.json` from the GLB                                                                                 |
| `pnpm room:export-for-blender`                 | Writes `assets-src/room/export/room-for-blender.glb`, the start of the GPU bake                                        |
| `pnpm backdrop [--source <photo>]`             | Prepares the photo seen through the window (see below)                                                                 |
| `pnpm poster`                                  | Builds, then renders the fallback stills `public/poster.webp` (1600×1000) and `public/poster-portrait.webp` (780×1688) |
| `pnpm og`                                      | Builds, then renders the social card `public/og.png` (1200×630)                                                        |
| `pnpm icons`                                   | Renders the favicon PNGs (32, 192 and 512 px) and writes `public/site.webmanifest`                                     |

- **`pnpm review:shots`** writes screenshots to `test-results/review/` for a person to look at:
  the room in its default pose, at the orbit limits and on portrait phones, and the flight into
  the screen (mid-flight, flight end, then the desktop) at 1440×900 in both themes, at 1920×1080
  and at 390×844. What fails the run: the view leaving the room (the camera-limit gap check: the
  orbit's corners at several landscape sizes, and 19 poses across the limits at 390×844 and
  412×915), and the flight's last frame not matching the desktop's wallpaper.
- **Rendered assets**, committed in `public/`. They show our own room or monogram, so they need
  no `CREDITS.md` entry:
  - `pnpm poster`: the stills that replace the room when it cannot run. Run it again after
    changing the room or its framing (`src/room/core/CameraRig.ts`).
  - `pnpm og`: the social card, the room with the hero's greeting and headline. Run it again after changing
    the room or the hero's text or style, and keep `OG_IMAGE` in `src/app/site.ts` (size, alt
    text) in step: the build checks the file against it.
  - `pnpm icons`: from `public/favicon.svg` and the site metadata in `src/app/site.ts`. Run it
    again after editing either.
- **`pnpm backdrop`** turns a photo into the view through the window. `--source` makes it the
  master (`assets-src/room/backdrop/source.jpg`: upright, at most 4096 px wide, no metadata); the
  crop, horizon, grading and credit are in `assets-src/room/backdrop/backdrop.config.ts`. It writes
  `src/room/assets/backdrop-high.webp`, `backdrop-low.webp` and `backdrop.meta.json` (committed),
  sized to everything the orbit can see through the window. The room fetches the photo after it is
  interactive and fades it in over the procedural skyline, which stays when the photo is missing
  or fails. A third-party photo needs its `CREDITS.md` entry first (the script checks). After a
  change, look at `pnpm review:shots`, then run `pnpm poster` and `pnpm og`.
- **`pnpm budget`** reads Vite's manifest (`<dist>/.vite/manifest.json`, kept by
  `build.manifest` in `vite.config.ts`) and `room.meta.json`. `--dist` points it at another build
  folder. A budget it cannot measure (a chunk not in the manifest) fails the check unless
  `--allow-missing` is passed.
- **A second Vite process** for the same project (a second `pnpm dev`, for example) refuses to
  start while the first runs. Pass `--bypass-lock`: `pnpm dev --bypass-lock`.

### Development switches

On the home page (`pnpm dev`, or a build):

| URL                       | Effect                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `#debug` or `?debug`      | The debug panel (lil-gui, loaded on demand): renderer numbers, camera pose, lights, orbit limits, tone mapping, quality tier |
| `?tier=low`, `?tier=high` | Forces the quality tier                                                                                                      |
| `?e2e`                    | Installs `window.__room`, the Playwright hook (`src/room/debug/testHook.ts`)                                                 |
| `?music`                  | Dev server only: the radio opens the music player with a generated test tone, before a real track exists                     |

The `?e2e` hook's main methods: `getPose`, `setPose`, `homePose` and `getLimits` (the orbit),
`info()` (tier, lighting, camera mode, frames, paused), `measureGap()` (pixels outside the room),
`screenPoint(name)` (where a node is on screen), `behavior(name)` and `behaviors()` (each
behavior's state), `interaction()` (raycasts, hover, callbacks fired, sounds),
`setAmbientTime(seconds)` (freezes ambient motion; 0 is the rest pose) and
`previewFlight(progress)` (the flight into the screen, frozen).

Sandboxes, served by `pnpm dev` only (the build ignores `dev/`):

- `/dev/desktop.html`: the desktop without the room. `?theme=light|dark|auto`, `?app=<id>` (opens
  an app), `?fresh` (a first visit again), `?quality=low` (solid surfaces) and `?hidden` (mounts
  without showing). `window.__os` is the desktop's handle; Exit hides it and offers a button to
  bring it back.
- `/dev/wallpaper.html`: `paintWallpaper` at several sizes in both themes. `?w=…&h=…&theme=dark`
  paints a single one.

## Folder map

```
index.html             Static shell: canvas, hero (LCP), "Open computer", loader, #os-root
src/main.ts            Entry: quality tier, loader and shell; lazy-loads the room
src/styles/            base.css (tokens, reset, HUD), fonts.css (self-hosted, latin only),
                       font-fallbacks.css (metric-matched local fallbacks)
src/app/               State machine, navigation (URL ↔ state), hash router, settings, app ids,
                       feature flags, site metadata; wallpaper.ts (desktop and 3D screen)
src/hud/               shell.ts (room ↔ desktop), loader, hud.css, music.ts (radio glue),
                       musicPlayer.ts (the player, a lazy chunk), musicDevTone.ts (dev only)
src/content/           Typed content from the CV, separate from the UI, plus music.ts (the
                       radio's track). See docs/content-guide.md
src/room/              three.js room, a lazy chunk: index.ts (createRoom), context.ts
                       (RoomContext), contract.ts (GLB contract types, shared with scripts and
                       tests), assets/ (room.glb, room.meta.json and the window photo
                       backdrop-*.webp with backdrop.meta.json, generated and committed)
  core/                Renderer, Ticker, AmbientMotion, CameraRig, Sizes, AssetLoader, quality
                       tiers, ScreenWallpaper, backdropPhoto (finds and loads the window photo)
  lighting/            Realtime and baked lighting modes, material conversions
  interaction/         InteractionManager, behavior extras parser
  behaviors/           One factory per behavior, and the registry (index.ts)
  audio/               AudioManager and the synthesized effects
  shaders/             The curtain's cloth shader
  util/                Easing, camera fit, screen framing (pure math)
  debug/               #debug panel and ?e2e test hook, both loaded on demand
src/os/                Preact desktop, a lazy chunk: index.tsx (mountOS), context.ts, shell
                       components (Desktop, MenuBar, Dock, Window, WindowLayer, Wallpaper...)
  wm/                  Window manager store, geometry, dragging
  apps/                registry.ts (lazy apps), AppHost, common.tsx (shared by the apps), one
                       file per app, terminal/ (command engine and history)
  styles/              Desktop CSS; apps-<name>.css loads with its app
  icons/               App tiles
src/pages/             Static pages rendered at build time: /resume/ and its JSON-LD
assets-src/room/       Room manifest, palette, default camera, fake AO, generators/ (procedural
                       parts), backdrop/ (the window photo's master and config; raw downloads
                       go in the git-ignored backdrop/_inbox/)
assets-src/vendor/     Vendored CC0 kits; raw downloads go in the git-ignored vendor/_inbox/
scripts/               Node scripts (run with tsx): build-static-pages, build-room, optimize-room,
                       room-meta, export-for-blender, check-budget, capture-poster, capture-og,
                       build-icons, build-backdrop
  lib/                 Shared helpers: head (icon and social tags), html, image-size, preview
                       (serves dist/ for the capture scripts), room-gltf, room-builder, kit,
                       backdrop-view (what the orbit sees through the window)...
dev/                   Dev-only sandboxes: desktop.html, wallpaper.html
public/                Served as is: favicon.svg, favicon-32.png, icon-192.png, icon-512.png,
                       site.webmanifest, og.png, poster.webp, poster-portrait.webp
tests/unit/            Vitest
e2e/                   Playwright specs: smoke, interaction, os, mobile, reduced-motion,
                       fallback, review, a11y (axe in every state, keyboard paths),
                       layout-shift (CLS ≤ 0.001), static-pages (heads, icons, manifest, CSS),
                       backdrop (the window photo); hero.ts and room.ts hold shared helpers
docs/                  ROADMAP, architecture, room-contract, content-guide, bake-gpu, lighthouse
```

## Architecture in brief

[`docs/architecture.md`](docs/architecture.md) has the full picture.

- **Page** (`index.html`, `src/main.ts`): the hero is static HTML and paints before any script.
  The entry starts the room behind it with a dynamic `import()`, so three.js never delays it.
  When the room cannot run (no WebGL2, a lost context) a lazy `<picture>` poster takes its place;
  it shows only under `<html data-room="unavailable">`, so a normal visit never downloads it.
- **Room** (`src/room/`): `createRoom(canvas, opts)` builds an explicit `RoomContext` (no
  singletons) and returns `RoomHandle { ready, flyToScreen, flyToOrbit, setPaused, dispose }`.
  It renders on demand and pauses when the tab is hidden or the desktop is open.
- **Desktop** (`src/os/`): `mountOS(container, { onExit })` mounts a fixed, fullscreen DOM
  overlay (no iframe). It is its own chunk, preloaded once the page is idle, or earlier when the
  pointer or the focus reaches "Open computer" or the pointer enters the 3D screen.
- **Shell** (`src/hud/shell.ts`): runs the way between them. Entering, the camera flies into the
  monitor, which already shows the desktop's wallpaper, while the desktop loads; the desktop then
  fades in and the room stops rendering. `<html data-app-phase>` mirrors the state machine
  (`src/app/state.ts`) for the CSS.
- **URL** (`src/app/navigation.ts`): `#/desktop[/<app>]`. Opening from the room adds a history
  entry, so Back leaves the desktop. Exit goes back when the room is the entry behind, and
  replaces the URL after a deep link. App switches replace the entry. On a phone, a detail view
  that replaces a list (a project, a company) pushes a history layer (`pushLayer`, through
  `useBackLayer` in `src/os/apps/common.tsx`), so Back closes it first; Exit drops the layers
  with one `history.go(-n)`. Without WebGL there is no flight: the desktop simply fades in.
- **Content** (`src/content/`): typed data consumed by the UI and by the static `/resume/` page.
- **Static pages** (`scripts/build-static-pages.ts`, run by `pnpm build`): writes `/resume/`,
  inlines the entry stylesheet into `index.html`, and adds the icons, social tags and JSON-LD.
  The canonical link and `og:image` need `SITE_URL`.

## Room GLB contract

The full specification is [`docs/room-contract.md`](docs/room-contract.md).

- One file, `src/room/assets/room.glb`, built by `pnpm room:build` from
  `assets-src/room/room.manifest.ts` and committed.
- Node names are PascalCase and unique.
- `extras.behavior` marks an interactive node and carries its parameters. Behaviors:
  `focusScreen`, `pressKey`, `hoverScale`, `swivel`, `ledBoard`, `cloth`, `toggleMusic`,
  `backdrop`. A new item that uses an existing behavior needs no code.
- Exactly one `focusScreen` node.
- `scene.extras.lighting` is `"realtime"` or `"baked"`. Baked switches the room to unlit
  `MeshBasicMaterial`s that keep their texture.
- A GLB baked in Blender follows the same contract through Custom Properties, so swapping
  lighting modes is replacing the file (see [`docs/bake-gpu.md`](docs/bake-gpu.md)).

## Performance budgets

| Metric                              | Budget                                           |
| ----------------------------------- | ------------------------------------------------ |
| Entry JS                            | ≤ 25 KB gzip                                     |
| Room chunk                          | ≤ 200 KB gzip                                    |
| Desktop chunk                       | ≤ 45 KB gzip JS and ≤ 12 KB gzip CSS             |
| Fonts on the room view              | ≤ 60 KB                                          |
| Desktop fonts                       | ≤ 50 KB                                          |
| `room.glb`                          | ≤ 350 KB in v1, ≤ 1.5 MB after the GPU bake      |
| Total until the room is interactive | ≤ 600 KB                                         |
| Window photo (after interactive)    | ≤ 250 KB high tier, ≤ 100 KB low tier            |
| Scene                               | ≤ 40 draw calls, ≤ 60k triangles, ≤ 4 materials  |
| Frame rate                          | 60 fps on desktop, ≥ 30 fps on a mid-range phone |
| Lighthouse (mobile)                 | Performance ≥ 85, Accessibility ≥ 95, SEO ≥ 95   |

- The room and desktop chunks are their entry module (`src/room/index.ts`, `src/os/index.tsx`)
  plus its static imports, minus what the entry chunk already loaded. The desktop's apps are
  dynamic imports, loaded when their window opens, so they are not part of the desktop chunk.
- Room-view fonts are the fonts `index.html` preloads plus the ones the entry CSS uses (today
  Nunito only: Inter is declared but nothing on the room view uses it). Desktop fonts are what
  the desktop adds (today Inter).
- `pnpm budget` checks every row except the frame rate and Lighthouse. Its "until interactive"
  total counts the entry CSS twice since the build inlines it into `index.html` (about 2.6 KB too
  high).
- Lighthouse scores, and why the home page's Performance is low on a machine without a GPU, are
  in [`docs/lighthouse.md`](docs/lighthouse.md).

## Conventions

- **three.js**: import named members (`import { Mesh } from 'three'`) and addons from
  `three/addons/...`. Biome rejects namespace imports from `three` so tree-shaking keeps working.
- **Rendering on demand**: nothing redraws unless asked. Work that ends (a tween, a key press)
  goes through `ctx.ticker.add(updater)`, returns `true` while it moves, and starts with
  `ctx.ticker.requestFrame()`. Motion nobody asked for (the chair, the curtain) goes through
  `ctx.ambient.add(animation)`: it stops under reduced motion and runs at 30 fps on the low tier.
- **Pointer**: at most one raycast per frame, against the behaviors' meshes only. A behavior's
  `pointer` role is `interactive` (hover and click), `solid` (blocks the ray, no reaction) or
  `none` (rays pass through).
- **Materials**: GLTFLoader shares one material between meshes. Clone it before giving one mesh
  its own texture or settings.
- **Browser vs Node**: `src/` is browser code, and Biome rejects Node built-ins there. Node code
  lives in `scripts/`, `tests/`, `e2e/` and the config files. All of them share one
  `tsconfig.json`, so browser code sees Node's timer types: use
  `ReturnType<typeof setTimeout>` for timer handles.
- **Relative imports of TypeScript files** in config files and scripts carry the `.ts` extension
  (Vite's native config loader requires it).
- **Preact**:
  - Preact 11 does not append `px` to numeric style values: pass strings (`` `${x}px` ``).
  - Components re-render on signal reads only with `@preact/signals` imported; `src/os/context.ts`
    imports it. The stores use `@preact/signals-core` and know nothing of Preact.
  - Move focus into a newly opened menu in `useLayoutEffect`, not `useEffect`: a key pressed
    before the next frame would otherwise reach the wrong element.
- **Glass**: an element with `backdrop-filter` stops its descendants from blurring what is behind
  it, so the menu bar draws its glass on a sibling layer (`.lh-menubar__glass`) and its menus
  keep their own blur.
- **Keyboard in apps**: Esc closes the window, or leaves a detail view first. An app that captures
  Tab (the Terminal) leaves Esc on an empty input to the window, so the keyboard can still get
  out.
- **Formatting**: Biome formats TypeScript, CSS, JSON, HTML and Markdown (it aligns tables), so
  run `pnpm format` after editing docs too.
- **Tests**: happy-dom replaces the global `URL`, so build file paths in tests with
  `import.meta.dirname` and `node:path`, not `new URL(..., import.meta.url)`.
- **Motion** is opt-in: CSS transitions and animations live under
  `@media (prefers-reduced-motion: no-preference)`, and JS checks the same preference. With
  reduced motion the camera stays put (the desktop only fades) and ambient animations stop.
- **Accessibility**: the hero and "Open computer" are real DOM, windows use `role="dialog"` with
  managed focus, and text contrast is at least 4.5:1. In the compact desktop every touch target
  is at least 44 px.
- **The poster stays lazy**: `loading="lazy"` on its image and hidden unless the room is
  unavailable. Showing it any other way downloads it on every visit.
- **axe stays at zero**: `e2e/a11y.spec.ts` fails on any serious or critical violation and lists
  the lesser ones. To keep it there:
  - a window body that scrolls with nothing focusable inside becomes a tab stop
    (`useKeyboardScroll` in `src/os/util.ts`);
  - no `<header>` at a window's top level (outside an `<article>` or `<section>`): it counts as
    one more banner landmark beside the menu bar;
  - hide labels visually (clip them), never with `display: none`, when they are a control's
    accessible name, like the compact dock's;
  - an accessible name contains the visible text: the site menu is "LH Site menu".
- **Fonts**: stacks are `"X Variable", "X", "X Fallback", Arial, sans-serif`. The fallback faces
  (`src/styles/font-fallbacks.css`) are local Arial or a clone, scaled to the web font's metrics,
  so the swap moves nothing (`e2e/layout-shift.spec.ts`).
- **Dependencies**: pnpm blocks install scripts unless `allowBuilds` in `pnpm-workspace.yaml`
  allows them. Nothing is allowed today. pnpm also enforces a minimum release age: pick the
  newest version that passes it instead of adding `minimumReleaseAgeExclude` entries.
- **TypeScript 7** is the native compiler. Its npm package exposes no JavaScript compiler API, so
  tools that import `typescript` as a library (typescript-eslint, for example) do not work.
  If `tsc` breaks, the fallback is `typescript@~6.0`.
