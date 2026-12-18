import './styles/fonts.css';
import './styles/font-fallbacks.css';
import './styles/base.css';
import './hud/hud.css';

import { setRoomStatus } from './app/state';
import { createLoader } from './hud/loader';
// Music (phase 6): the radio opens the player, which loads on demand; inert while music is off.
import { roomFeatures, toggleMusicPlayer } from './hud/music';
import { createShell } from './hud/shell';
import roomUrl from './room/assets/room.glb?url';
import { detectQuality } from './room/core/quality';

// The hero in index.html is static DOM and paints before this module runs. The 3D room loads
// behind it with a dynamic import(), so three.js stays out of the entry chunk and never delays
// the LCP. `<html data-room>` tells the stylesheet where the room is: loading, ready (fade the
// canvas in) or unavailable (keep the static background).
//
// The shell (src/hud/shell.ts) runs the way between the room and the desktop, which is another
// chunk, and keeps it in step with the URL (`#/desktop[/<app>]`).

type RoomView = 'loading' | 'ready' | 'unavailable';

const loader = createLoader();
const quality = detectQuality();
const shell = createShell({
  container: document.getElementById('os-root') ?? document.body,
  openButton: document.getElementById('open-computer'),
  lowQuality: quality.tier === 'low',
});

function showRoom(view: RoomView): void {
  document.documentElement.dataset.room = view;
}

function roomUnavailable(): void {
  shell.detachRoom();
  setRoomStatus('unavailable');
  showRoom('unavailable');
  loader.fail();
  shell.preloadWhenIdle();
}

/** Whether this browser can create a WebGL2 context at all (blocklisted GPUs cannot). */
function supportsWebGL2(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

async function startRoom(canvas: HTMLCanvasElement): Promise<void> {
  showRoom('loading');
  loader.start();

  // Start downloading the GLB now, so it overlaps the room chunk's download.
  const glb = fetch(roomUrl);
  glb.catch(() => {}); // The room reports a failed fetch through `ready`.

  let lost = false;
  try {
    const { createRoom } = await import('./room');
    const room = createRoom(canvas, {
      quality,
      glb,
      onScreenActivate: () => void shell.open(),
      onScreenHover: () => shell.preload(),
      // Music (phase 6): `features.music` and a track, or `?music` in development.
      features: roomFeatures(),
      onMusicToggle: toggleMusicPlayer,
      onProgress: (progress) => loader.progress(progress),
      onContextLost: () => {
        lost = true;
        console.warn('[room] The WebGL context was lost; showing the fallback.');
        roomUnavailable();
      },
    });
    shell.attachRoom(room);
    await room.ready;
    if (lost) return;
    setRoomStatus('ready');
    showRoom('ready');
    loader.done();
    shell.preloadWhenIdle();
  } catch (error) {
    console.error('[room] The room could not load.', error);
    roomUnavailable();
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('canvas.scene');
if (canvas && supportsWebGL2()) {
  void startRoom(canvas);
} else {
  roomUnavailable();
}

// A deep link (`#/desktop/projects`) opens the desktop now; the room keeps loading behind it.
void shell.start();
