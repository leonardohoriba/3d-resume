# 3d-resume

**[View the live site](https://leonardohoriba.github.io/)**

`3d-resume` is Leonardo Horiba's interactive portfolio, built with three.js, Preact, and Vite.
Explore a low-poly 3D room and open the computer to browse his work experience, projects, skills,
and contact details in a virtual desktop.

Read the printable resume at `/resume/` or
[view the PDF on Google Drive](https://drive.google.com/file/d/1N6Wxqt_UOn68qiFNWCeOSMNy7KexwHOD/view?usp=sharing).

## Prerequisites

- [fnm](https://github.com/Schniz/fnm) to manage Node
- Node 26 (the version is pinned in `.node-version`)
- pnpm 12

```sh
fnm install                 # reads .node-version
fnm use
npm install -g pnpm@12
pnpm install
pnpm exec playwright install chromium   # once, for the end-to-end tests
```

## Run

```sh
pnpm dev                    # dev server at http://localhost:5173
pnpm build && pnpm preview  # production build served at http://127.0.0.1:4173
```

With `pnpm dev` running, two sandboxes help with the desktop alone:

- `/dev/desktop.html`: the desktop without the room (`?app=projects`, `?theme=dark`, `?fresh`);
- `/dev/wallpaper.html`: the desktop wallpaper at several sizes, in both themes.

Add `#debug` to the home page's URL for the room's debug panel.

## Test and build

```sh
pnpm check          # typecheck + lint + unit tests
pnpm e2e            # Playwright on desktop and mobile viewports, against the production build
pnpm review:shots   # screenshots of the room and the transition in test-results/review/
pnpm build && pnpm budget   # production build, then the performance budgets
```

The end-to-end tests launch Chromium with SwiftShader, so WebGL works on machines without a GPU.

## Rendered images

The images in `public/` are rendered from the site itself and committed. Regenerate them after
changing what they show:

```sh
pnpm poster   # the room's stills for browsers without WebGL (builds first)
pnpm og       # the 1200×630 social card (builds first)
pnpm icons    # the favicon PNGs and site.webmanifest, from public/favicon.svg
```

The view through the window is a photo prepared by `pnpm backdrop` (today a CC0 photo of Rio de
Janeiro, credited in `CREDITS.md`). To use another one, put it in the git-ignored
`assets-src/room/backdrop/_inbox/`, then:

```sh
pnpm backdrop --source assets-src/room/backdrop/_inbox/<photo>.jpg
```

## Project status

All phases (0 to 13) are done: the room, the desktop and its apps, the way between them, the
mobile layout with the no-WebGL fallback, the accessibility, SEO and budget work, and the docs.
Hosting, the GPU-baked lighting and a few content items are still pending. [`docs/ROADMAP.md`](docs/ROADMAP.md) tracks the phases and the pending work, and
[`docs/lighthouse.md`](docs/lighthouse.md) has the Lighthouse scores.

## More

- [`CLAUDE.md`](CLAUDE.md): project rules, commands, folder map, budgets and conventions.
- [`docs/architecture.md`](docs/architecture.md): how the room, the desktop and the build fit
  together.
- [`docs/content-guide.md`](docs/content-guide.md): editing the content.
- [`docs/room-contract.md`](docs/room-contract.md) and [`docs/bake-gpu.md`](docs/bake-gpu.md):
  the room file and the GPU bake.
- [`CREDITS.md`](CREDITS.md): third-party assets and their licenses.
