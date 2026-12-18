import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppId } from '../../src/app/apps.ts';
import { createHashRouter, type RouterWindow } from '../../src/app/router.ts';
import { createAppState } from '../../src/app/state.ts';
import { createShell, type OSModule, type ShellRoom } from '../../src/hud/shell.ts';
import type { OSHandle, OSOptions } from '../../src/os/index.tsx';

/** A window for the router whose history only records what the shell does. */
function fakeWindow(hash = '') {
  const events = new EventTarget();
  const location = { hash, pathname: '/', search: '' };
  const setUrl = (url?: string | URL | null) => {
    const text = String(url ?? '');
    location.hash = text.includes('#') ? text.slice(text.indexOf('#')) : '';
  };
  const history = {
    pushState: vi.fn((_s: unknown, _t: string, url?: string | URL | null) => setUrl(url)),
    replaceState: vi.fn((_s: unknown, _t: string, url?: string | URL | null) => setUrl(url)),
  };
  return { win: Object.assign(events, { location, history }) as unknown as RouterWindow, location };
}

const shells: Array<{ dispose(): void }> = [];

/** Everything the shell touches, faked, with a log of the order things happen in. */
function setup({ hash = '', roomReady = true, failImport = false } = {}) {
  const log: string[] = [];
  const container = document.createElement('div');
  const button = document.createElement('button');
  document.body.append(container, button);

  let options: OSOptions | null = null;
  const os: OSHandle = {
    show: vi.fn(async (appId?: AppId | null) => {
      log.push(`show:${appId ?? ''}`);
    }),
    hide: vi.fn(async () => {
      log.push('hide');
    }),
    open: vi.fn((appId: AppId) => {
      log.push(`open:${appId}`);
    }),
    preload: vi.fn(async () => {}),
    visible: false,
    unmount: vi.fn(),
  };
  const loadOS = vi.fn(async (): Promise<OSModule> => {
    if (failImport) throw new Error('offline');
    return {
      mountOS: (_container: HTMLElement, opts: OSOptions) => {
        options = opts;
        log.push('mount');
        return os;
      },
    };
  });
  const room: ShellRoom = {
    flyToScreen: vi.fn(async () => {
      log.push('flyToScreen');
    }),
    flyToOrbit: vi.fn(async () => {
      log.push('flyToOrbit');
    }),
    setPaused: vi.fn((paused: boolean) => {
      log.push(paused ? 'pause' : 'resume');
    }),
  };

  const { win, location } = fakeWindow(hash);
  const state = createAppState();
  const back = vi.fn();
  const shell = createShell({
    container,
    openButton: button,
    lowQuality: false,
    state,
    router: createHashRouter(win),
    loadOS,
    back,
  });
  shells.push(shell);
  shell.attachRoom(room);
  if (roomReady) state.setRoomStatus('ready');
  return {
    shell,
    state,
    room,
    os,
    button,
    log,
    loadOS,
    location,
    back,
    desktopOptions: () => options,
  };
}

afterEach(() => {
  for (const shell of shells.splice(0)) shell.dispose();
  document.body.replaceChildren();
  delete document.documentElement.dataset.appPhase;
  vi.restoreAllMocks();
});

describe('shell', () => {
  it('"Open computer" flies in, shows the desktop, then pauses the room', async () => {
    const { button, shell, state, log, location } = setup();
    button.click();
    expect(state.phase.value).toBe('entering');
    expect(document.documentElement.dataset.appPhase).toBe('entering');
    await shell.navigation.settled();
    expect(state.phase.value).toBe('os');
    expect(document.documentElement.dataset.appPhase).toBe('os');
    expect(log).toEqual(['flyToScreen', 'mount', 'show:', 'pause']);
    expect(location.hash).toBe('#/desktop');
  });

  it('the desktop Exit resumes the room first, then fades out, gives focus back and flies back', async () => {
    const { button, shell, state, log, desktopOptions, back } = setup();
    button.focus();
    button.click();
    await shell.navigation.settled();
    (document.activeElement as HTMLElement | null)?.blur();
    log.length = 0;

    desktopOptions()?.onExit();
    await shell.navigation.settled();
    expect(state.phase.value).toBe('room');
    expect(log).toEqual(['resume', 'hide', 'flyToOrbit']);
    expect(document.activeElement).toBe(button);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('mirrors the focused app in the URL', async () => {
    const { shell, desktopOptions, location } = setup();
    await shell.open();
    desktopOptions()?.onActiveAppChange?.('projects');
    expect(location.hash).toBe('#/desktop/projects');
  });

  it('does not fly while the room loads; a deep link opens the app at once', async () => {
    const { shell, state, log, room } = setup({ hash: '#/desktop/projects', roomReady: false });
    await shell.start();
    expect(state.phase.value).toBe('os');
    expect(log).toEqual(['mount', 'show:projects', 'pause']);
    expect(room.flyToScreen).not.toHaveBeenCalled();

    await shell.navigation.exit();
    expect(state.phase.value).toBe('loading');
  });

  it('without a room (no WebGL) the desktop still opens and closes', async () => {
    const { shell, state, log } = setup({ roomReady: false });
    shell.detachRoom();
    state.setRoomStatus('unavailable');
    await shell.open();
    expect(state.phase.value).toBe('os');
    await shell.navigation.exit();
    expect(state.phase.value).toBe('room');
    expect(log).toEqual(['mount', 'show:', 'hide']);
  });

  it('a room that arrives while the desktop is open starts paused', async () => {
    const { shell } = setup({ hash: '#/desktop', roomReady: false });
    shell.detachRoom();
    await shell.start();
    const late: ShellRoom = { flyToScreen: vi.fn(), flyToOrbit: vi.fn(), setPaused: vi.fn() };
    shell.attachRoom(late);
    expect(late.setPaused).toHaveBeenCalledWith(true);
  });

  it('when the desktop code fails to load, the camera flies back and the room stays', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { shell, state, log, location } = setup({ failImport: true });
    await shell.open();
    await shell.navigation.settled();
    expect(state.phase.value).toBe('room');
    expect(log).toEqual(['flyToScreen', 'flyToOrbit']);
    expect(location.hash).toBe('');
    expect(error).toHaveBeenCalled();
  });

  it('preloads the desktop code on hover and focus of "Open computer", once', async () => {
    const { button, loadOS } = setup();
    button.dispatchEvent(new Event('pointerenter'));
    button.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    expect(loadOS).toHaveBeenCalledTimes(1);
  });
});
