/**
 * The desktop's apps: title, icon, tile colors, window size and a lazily imported component.
 *
 * Each app's code is its own chunk, loaded the first time its window opens (or earlier, through
 * `preloadApp`). To build a real app, add `src/os/apps/<Name>.tsx` with a default export that
 * takes `AppProps`, and point its `load` here at the new file. Nothing else changes.
 */

import type { LucideIcon } from 'lucide-preact';
import {
  BriefcaseBusiness,
  FileText,
  FolderGit2,
  Mail,
  Sparkles,
  SquareTerminal,
  UserRound,
} from 'lucide-preact';
import { APP_IDS, type AppId } from '../../app/apps';
import { features } from '../../app/features';
import { ui } from '../../content/ui-strings';
import type { Size } from '../wm/geometry';
import type { AppModule } from './types';

/** The two ends of an app tile's gradient, light (top left) to dark (bottom right). */
export interface TileGradient {
  readonly from: string;
  readonly to: string;
}

export interface AppDefinition {
  readonly id: AppId;
  readonly title: string;
  readonly icon: LucideIcon;
  readonly tile: TileGradient;
  /** Window size on a large screen; smaller screens shrink it to fit. */
  readonly size: Size;
  /** Smallest size the visitor can resize the window to. */
  readonly minSize?: Size;
  /** Whether the app shows in the dock and on the desktop. */
  readonly enabled: boolean;
  readonly load: () => Promise<AppModule>;
}

/*
 * Tile colors come from the room's palette: terracotta, honey wood, sage, plum, mustard,
 * cornflower and charcoal.
 */
export const APPS: Readonly<Record<AppId, AppDefinition>> = {
  about: {
    id: 'about',
    title: ui.apps.about,
    icon: UserRound,
    tile: { from: '#f0a27c', to: '#c2533a' },
    size: { w: 720, h: 540 },
    enabled: true,
    load: () => import('./About'),
  },
  experience: {
    id: 'experience',
    title: ui.apps.experience,
    icon: BriefcaseBusiness,
    tile: { from: '#ebbd80', to: '#b06d38' },
    size: { w: 820, h: 600 },
    enabled: true,
    load: () => import('./Experience'),
  },
  projects: {
    id: 'projects',
    title: ui.apps.projects,
    icon: FolderGit2,
    tile: { from: '#a9d39c', to: '#4c8a50' },
    size: { w: 900, h: 620 },
    enabled: true,
    load: () => import('./Projects'),
  },
  skills: {
    id: 'skills',
    title: ui.apps.skills,
    icon: Sparkles,
    tile: { from: '#c4abe2', to: '#74539f' },
    size: { w: 720, h: 540 },
    enabled: true,
    load: () => import('./Skills'),
  },
  resume: {
    id: 'resume',
    title: ui.apps.resume,
    icon: FileText,
    tile: { from: '#f6d277', to: '#d08f2c' },
    size: { w: 820, h: 640 },
    enabled: true,
    load: () => import('./Resume'),
  },
  contact: {
    id: 'contact',
    title: ui.apps.contact,
    icon: Mail,
    tile: { from: '#a3c2f2', to: '#4a6fbd' },
    size: { w: 560, h: 460 },
    enabled: true,
    load: () => import('./Contact'),
  },
  terminal: {
    id: 'terminal',
    title: ui.apps.terminal,
    icon: SquareTerminal,
    tile: { from: '#66626f', to: '#232129' },
    size: { w: 680, h: 440 },
    enabled: features.terminal,
    load: () => import('./Terminal'),
  },
};

/** Apps shown in the dock and on the desktop, in `APP_IDS` order. */
export const VISIBLE_APPS: readonly AppId[] = APP_IDS.filter((id) => APPS[id].enabled);

const loaded = new Map<AppId, AppModule>();
const pending = new Map<AppId, Promise<AppModule>>();

/** The app's module if it has already loaded, so a window can render it without a flash. */
export function loadedApp(appId: AppId): AppModule | undefined {
  return loaded.get(appId);
}

/** Loads an app's module once. A failed load is forgotten, so the next call retries. */
export function loadApp(appId: AppId): Promise<AppModule> {
  const ready = loaded.get(appId);
  if (ready) return Promise.resolve(ready);
  let promise = pending.get(appId);
  if (!promise) {
    promise = APPS[appId].load().then(
      (module) => {
        loaded.set(appId, module);
        pending.delete(appId);
        return module;
      },
      (error: unknown) => {
        pending.delete(appId);
        throw error;
      },
    );
    pending.set(appId, promise);
  }
  return promise;
}

/** Starts loading an app ahead of time (e.g. during the camera flight). Never rejects. */
export function preloadApp(appId: AppId): Promise<void> {
  return loadApp(appId).then(
    () => {},
    () => {},
  );
}
