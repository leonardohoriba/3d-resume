/**
 * Dev sandbox for the desktop: mounts it fullscreen, without the room. `onExit` logs, shows a
 * toast and hides the desktop, with a button to bring it back. `window.__os` is the handle, for
 * the console and for screenshot scripts.
 */

import '../src/styles/fonts.css';

import { isAppId } from '../src/app/apps';
import { isThemePreference, settings } from '../src/app/settings';
import { mountOS, type OSHandle } from '../src/os';
import { DESKTOP_VISITED_KEY } from '../src/os/firstVisit';

declare global {
  interface Window {
    __os?: OSHandle;
  }
}

const params = new URLSearchParams(location.search);

if (params.has('fresh')) {
  try {
    localStorage.removeItem(DESKTOP_VISITED_KEY);
  } catch {
    // Storage blocked: every visit is a first visit anyway.
  }
}

const theme = params.get('theme');
if (isThemePreference(theme)) settings.theme.value = theme;

function toast(message: string): void {
  const element = document.createElement('div');
  element.className = 'dev-toast';
  element.setAttribute('role', 'status');
  element.textContent = message;
  document.body.append(element);
  setTimeout(() => element.remove(), 3000);
}

function reopenButton(os: OSHandle): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dev-reopen';
  button.textContent = 'Open the desktop again';
  button.addEventListener('click', () => {
    button.remove();
    void os.show();
  });
  document.body.append(button);
  button.focus();
}

const container = document.getElementById('os-root');
if (container) {
  const os = mountOS(container, {
    lowQuality: params.get('quality') === 'low',
    onExit: () => {
      console.info('[dev] onExit() called: the room would come back now.');
      toast('onExit() called: the room would come back now.');
      void os.hide().then(() => reopenButton(os));
    },
    onActiveAppChange: (appId) => console.debug('[dev] active app:', appId),
  });
  window.__os = os;
  const app = params.get('app');
  if (!params.has('hidden')) void os.show(isAppId(app) ? app : null);
}
