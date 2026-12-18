# Roadmap

## Pending

1. **GPU lighting bake.** Bake the room's lighting in Blender with Cycles (OptiX) on an NVIDIA
   GPU, export a GLB that follows the room contract with `scene.extras.lighting = "baked"`, and
   replace `src/room/assets/room.glb`. Follow the step-by-step guide in
   [`docs/bake-gpu.md`](bake-gpu.md) (start with `pnpm room:export-for-blender`). Budget after the
   bake: `room.glb` ≤ 1.5 MB.
2. **Hosting and deploy.** Choose the host, add CI (`pnpm check`, `pnpm build`, `pnpm budget`,
   `pnpm e2e`), serve `/assets/*` with immutable cache headers, and set a Content Security
   Policy whose `script-src` includes `'wasm-unsafe-eval'` for the meshopt decoder. Both pages
   have an inline `<style>` (the build inlines the entry stylesheet into `index.html`, and
   `/resume/` has its CSS inline), so `style-src` needs `'unsafe-inline'` or their hashes. There is no
   canonical domain yet: once there is one, build with `SITE_URL=https://<domain>` (CI variable or
   `.env`). Without it the build still writes `robots.txt` but skips `sitemap.xml`, the canonical
   links and the absolute Open Graph URLs (`og:url`, `og:image`), and logs a notice. The host must
   also serve `/resume/index.html` at `/resume/` and redirect `/resume` to `/resume/`. Leave
   `dist/.vite/` out of the deploy: it holds the build manifest, which only `pnpm budget` reads.
3. **Content.** A CC0 music track (follow the steps at the top of `src/content/music.ts`), a
   profile photo to replace the initials avatar, and personal items for the room (edit
   `assets-src/room/room.manifest.ts`, then run `pnpm room:build`). Optionally, an own photo for
   the window in place of the CC0 view of Rio (`pnpm backdrop --source <photo>`, then adjust
   `assets-src/room/backdrop/backdrop.config.ts`; see CLAUDE.md).
4. **Real-device check.** Verify the iOS safe-area insets and the on-screen keyboard behavior on
   a real device (the compact desktop measures the keyboard through `visualViewport` on Safari;
   see `src/os/viewport.ts`).
5. **Lighthouse on a real GPU.** Measure the home page's Performance again on a machine with a GPU
   ([`docs/lighthouse.md`](lighthouse.md) was measured with software WebGL, which inflates Total
   Blocking Time). If it is still under 85 on mobile, consider starting the ambient animations
   only after the first interaction or once the page is idle.

## Phases

- [x] 0. **Environment**: fnm, Node 26, pnpm 12 and the git repository.
- [x] 1. **Scaffold and base docs**: configs, `index.html` with the static hero, `CLAUDE.md`,
      `README.md`, `CREDITS.md` and this roadmap.
- [x] 2. **Content, state and static page**: `src/content/*` from the CV, `src/app/*`,
      `scripts/build-static-pages.ts` (`/resume/` without JS).
- [x] 3. **Room pipeline**: the Kenney Furniture Kit (CC0), procedural generators, manifest,
      palette, `scripts/build-room.ts` and `docs/room-contract.md`. GLB ≤ 350 KB and ≤ 4 materials.
- [x] 4. **Room core**: renderer, camera rig, realtime lighting, the real loader, the `#debug`
      panel and `pnpm review:shots`.
- [x] 5. **Basic interactions**: `InteractionManager`, `hoverScale`, `pressKey`, `swivel` and
      synthesized sound effects.
- [x] 6. **Special behaviors**: `ledBoard`, `cloth`, `backdrop`, `toggleMusic` and the music
      player behind a feature flag.
- [x] 7. **Room and desktop round trip**: `focusScreen`, the shared wallpaper, the state machine,
      the hash router and a provisional desktop with "Exit".
- [x] 8. **Desktop shell**: top bar, dock, window manager and glass in light and dark themes.
- [x] 9. **Content apps**: About, Experience, Projects, Skills, Resume and Contact, plus deep
      links.
- [x] 10. **Terminal** (optional).
- [x] 11. **Mobile and fallback**: quality tiers, adaptive DPR, portrait framing, the compact
      desktop and the no-WebGL fallback. In the compact layout the theme and sound settings live
      in the site menu, and the browser's Back closes a detail view first (history layers).
- [x] 12. **Accessibility, SEO and budget**: axe checks and keyboard paths, the social card
      (`og.png`), icons and web app manifest, meta tags and JSON-LD, metric-matched font
      fallbacks, the inlined entry stylesheet, `pnpm budget` and Lighthouse
      ([`docs/lighthouse.md`](lighthouse.md)).
- [x] 13. **Final docs**: `README.md`, `docs/*` (including `bake-gpu.md`) and `CREDITS.md`.
      `pnpm check && pnpm build && pnpm e2e` pass.

## Personalisation

- [x] Hero: "hi, i'm leo" and "software engineer - portfolio", lighter type, placed further from
      the corner; "Open computer" as a small button in the top-right corner.
- [x] The chair sways facing the desk only.
- [x] The window shows a photo of Rio de Janeiro (`pnpm backdrop`), loaded after the room.
- [x] A lighter room: the shade behind the hero is a faint corner gradient plus a soft glow that
      follows the text (4.5:1 kept); the window photo uses the full frame with a pale, hazy sky.
