# Lighthouse

Scores of the production build, measured on 2026-11-30 with Lighthouse 13.6.0 in Playwright's
Chromium (Chrome for Testing 159), served by `pnpm preview` and built without `SITE_URL`. The
machine has no GPU: Chromium renders WebGL with SwiftShader, on the CPU.

| Page       | Preset  | Performance | Accessibility | Best Practices | SEO | FCP   | LCP   | TBT       | CLS | Speed Index |
| ---------- | ------- | ----------- | ------------- | -------------- | --- | ----- | ----- | --------- | --- | ----------- |
| `/`        | mobile  | 70          | 100           | 100            | 100 | 0.6 s | 0.6 s | 5,450 ms  | 0   | 2.5 s       |
| `/`        | desktop | 68          | 100           | 100            | 100 | 0.2 s | 0.2 s | 27,390 ms | 0   | 1.5 s       |
| `/resume/` | mobile  | 100         | 100           | 100            | 100 | 0.6 s | 0.6 s | 0 ms      | 0   | 0.6 s       |
| `/resume/` | desktop | 100         | 100           | 100            | 100 | 0.2 s | 0.2 s | 0 ms      | 0   | 0.2 s       |

Targets: Performance ≥ 85 on mobile (CLAUDE.md) and ≥ 95 on desktop, Accessibility ≥ 95, SEO ≥ 95.
Accessibility, Best Practices and SEO meet them everywhere, and `/resume/` meets all of them. The
home page's Performance misses only because of Total Blocking Time, which scores 0 here.

## Software rendering (SwiftShader)

Without a GPU, every frame of the room blocks the main thread for about 150 ms while Chromium waits
for SwiftShader; the room's own JavaScript takes a few milliseconds of each. The room renders
continuously while its ambient motion runs (the chair, the curtain, the LED board), so the page
never goes quiet: Lighthouse waits until its 45 s limit and counts every frame as a long task.

Audits this inflates: Total Blocking Time (30% of the Performance score), Time to Interactive, Max
Potential First Input Delay, "Minimize main-thread work" and "Reduce JavaScript execution time"
(the time shows as "Other", attributed to the room chunk), and Speed Index on desktop (the room
fades in only once its shaders have compiled on the CPU). FCP, LCP and CLS do not depend on the
room: the hero is static HTML.

Two diagnostic runs of the home page isolate the effect:

| Home page, diagnostic                               | Mobile | Desktop | TBT (mobile / desktop) |
| --------------------------------------------------- | ------ | ------- | ---------------------- |
| Reduced motion (`--force-prefers-reduced-motion`)   | 81     | 92      | 820 ms / 230 ms        |
| No WebGL (`--disable-3d-apis`, the poster fallback) | 100    | 100     | 0 ms / 0 ms            |

With reduced motion the room renders only on demand; what blocks is its start-up (shader
compilation and the first frames, mostly waiting on SwiftShader). Without WebGL the page itself,
its scripts and the desktop's preloading block nothing. On a device with a GPU, a frame costs the
main thread a few milliseconds.

## Fixed

- **Render-blocking stylesheet.** The entry stylesheet (about 3 KB gzipped) is inlined into
  `index.html` at build time (`scripts/build-static-pages.ts`). FCP and LCP on mobile went from
  0.8 s to 0.6 s.

## Left as is

- **Reduce unused JavaScript** (about 70 KB of the room chunk): three.js code that runs later
  (interaction, the flight to the screen). The chunk is within its budget.
- **Missing source maps**: production builds ship none on purpose (`build.sourcemap` is off).
  Informational; Best Practices is 100.
- **Network dependency tree**: the longest chain is the desktop chunk, preloaded on purpose once
  the page is idle. Informational.
- **Cache headers**: `vite preview` sends none, and Lighthouse does not flag them on a local
  address. Long-lived caching of `/assets/*` belongs to the host (ROADMAP, "Hosting and deploy").

## Running it again

```sh
pnpm build && pnpm preview    # in another terminal
CHROME_PATH="$(node -e "console.log(require('@playwright/test').chromium.executablePath())")" \
  pnpm dlx lighthouse@13.6.0 http://127.0.0.1:4173/ \
  --only-categories=performance,accessibility,best-practices,seo \
  --chrome-flags="--headless=new --enable-unsafe-swiftshader --ignore-gpu-blocklist --no-sandbox" \
  --output=html --output-path=./lighthouse-home-mobile.html
```

Add `--preset=desktop` for the desktop preset, and use `http://127.0.0.1:4173/resume/` for the
resume. Keep the reports out of the repository.
