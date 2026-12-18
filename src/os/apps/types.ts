import type { ComponentType } from 'preact';
import type { AppId } from '../../app/apps';

/** What every app component receives from its window. */
export interface AppProps {
  readonly appId: AppId;
  /** The window's DOM id. Prefix ids inside the app with it so they stay unique. */
  readonly windowId: string;
  /** True in the compact (phone) layout, where the window fills the screen. */
  readonly compact: boolean;
  /** Opens another app, or focuses it when it is already open (e.g. Resume links to Contact). */
  openApp(appId: AppId): void;
}

/** The shape of an app module: its component is the default export. */
export interface AppModule {
  default: ComponentType<AppProps>;
}
