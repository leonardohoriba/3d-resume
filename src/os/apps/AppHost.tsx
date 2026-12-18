import { useEffect, useErrorBoundary, useState } from 'preact/hooks';
import type { AppId } from '../../app/apps';
import { ui } from '../../content/ui-strings';
import { useOS } from '../context';
import { loadApp, loadedApp } from './registry';
import type { AppModule } from './types';

/**
 * Renders an app inside its window: loads the app's chunk on first use, shows a quiet loading
 * state meanwhile, and contains errors so a broken app cannot take the desktop down.
 */
export function AppHost({ appId, windowId }: { appId: AppId; windowId: string }) {
  const { openApp, compact } = useOS();
  const [module, setModule] = useState<AppModule | null>(() => loadedApp(appId) ?? null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [renderError, resetRenderError] = useErrorBoundary((error) => {
    console.error(`[desktop] The ${appId} app crashed.`, error);
  });

  // `attempt` is a dependency on purpose: bumping it re-runs the load after a failure.
  useEffect(() => {
    if (module) return;
    let alive = true;
    loadApp(appId).then(
      (loaded) => {
        if (alive) setModule(loaded);
      },
      (error: unknown) => {
        console.error(`[desktop] The ${appId} app could not load.`, error);
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [appId, module, attempt]);

  if (failed || renderError) {
    return (
      <div class="app app--center" role="alert">
        <p class="app-lead">{ui.desktop.appFailed}</p>
        <button
          type="button"
          class="app-button"
          onClick={() => {
            setFailed(false);
            resetRenderError();
            setAttempt((n) => n + 1);
          }}
        >
          {ui.desktop.retry}
        </button>
      </div>
    );
  }

  if (!module) {
    return (
      <div class="app app--center" aria-busy="true">
        <span class="lh-spinner" aria-hidden="true" />
        <span class="lh-sr-only">{ui.desktop.loadingApp}</span>
      </div>
    );
  }

  const App = module.default;
  return <App appId={appId} windowId={windowId} compact={compact.value} openApp={openApp} />;
}
