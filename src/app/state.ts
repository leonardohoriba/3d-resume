/**
 * The app's top-level state machine: is the visitor looking at the room or at the desktop, and is
 * a transition between them running? Plain signals, no UI imports: the room, the HUD and the
 * desktop register their side of each transition with `registerTransitionHandlers`.
 *
 *   loading ──▶ room ──▶ entering ──▶ os ──▶ exiting ──▶ room
 *      └──────────────────▲  (a deep link can enter before the room has loaded)
 *
 * `loading` means the room view while the room is still loading. A failed transition rolls back
 * to where it started.
 */

import { computed, type ReadonlySignal, signal } from '@preact/signals-core';
import type { AppId } from './apps';

export type AppPhase = 'loading' | 'room' | 'entering' | 'os' | 'exiting';
export type RoomStatus = 'pending' | 'ready' | 'unavailable';

const EDGES: Readonly<Record<AppPhase, readonly AppPhase[]>> = {
  // The room settled (ready or unavailable), or a deep link opens the desktop right away.
  loading: ['room', 'entering'],
  room: ['entering'],
  // Done, or rolled back to the room view (still loading or not) when entering fails.
  entering: ['os', 'room', 'loading'],
  os: ['exiting'],
  // Done (back to the room, which may still be loading), or rolled back when exiting fails.
  exiting: ['room', 'loading', 'os'],
};

/** Whether the machine allows moving from one phase to another. Staying put is not a move. */
export function canTransition(from: AppPhase, to: AppPhase): boolean {
  return EDGES[from].includes(to);
}

export interface TransitionHandlers {
  /** Runs the room-to-desktop transition (camera flight, desktop import, fade). */
  enter(appId: AppId | null): void | Promise<void>;
  /** Runs the desktop-to-room transition. */
  exit(): void | Promise<void>;
  /** Opens or focuses an app when `enterOS(appId)` is called while the desktop is already open. */
  open?(appId: AppId): void;
}

export interface AppState {
  readonly phase: ReadonlySignal<AppPhase>;
  readonly roomStatus: ReadonlySignal<RoomStatus>;
  /** True while entering or exiting. */
  readonly busy: ReadonlySignal<boolean>;
  /** Reports the room's loading result. Leaving `pending` moves `loading` to `room`. */
  setRoomStatus(status: RoomStatus): void;
  /**
   * Opens the desktop, optionally on an app. Resolves when the machine has settled. While a
   * transition runs it does nothing and returns that transition's promise.
   */
  enterOS(appId?: AppId | null): Promise<void>;
  /** Returns to the room. Same idempotency rules as `enterOS`. */
  exitOS(): Promise<void>;
  /** Installs the visual side of the transitions. Returns a function that removes it. */
  registerTransitionHandlers(handlers: TransitionHandlers): () => void;
}

export function createAppState(): AppState {
  const phase = signal<AppPhase>('loading');
  const roomStatus = signal<RoomStatus>('pending');
  const busy = computed(() => phase.value === 'entering' || phase.value === 'exiting');
  let handlers: TransitionHandlers | null = null;
  let inFlight: Promise<void> | null = null;

  const settled = (): Promise<void> => inFlight ?? Promise.resolve();
  const roomPhase = (): AppPhase => (roomStatus.peek() === 'pending' ? 'loading' : 'room');

  function moveTo(to: AppPhase): void {
    const from = phase.peek();
    if (!canTransition(from, to)) throw new Error(`Invalid phase transition: ${from} -> ${to}`);
    phase.value = to;
  }

  function run(
    via: 'entering' | 'exiting',
    work: () => void | Promise<void>,
    done: () => AppPhase,
    rollback: () => AppPhase,
  ): Promise<void> {
    moveTo(via);
    const transition = (async () => {
      try {
        await work();
        moveTo(done());
      } catch (error) {
        moveTo(rollback());
        console.error(`[state] ${via} failed; rolled back.`, error);
      } finally {
        inFlight = null;
      }
    })();
    inFlight = transition;
    return transition;
  }

  return {
    phase,
    roomStatus,
    busy,

    setRoomStatus(status) {
      if (status === 'pending' && roomStatus.peek() !== 'pending') {
        throw new Error('The room status cannot go back to pending.');
      }
      roomStatus.value = status;
      if (status !== 'pending' && phase.peek() === 'loading') moveTo('room');
    },

    enterOS(appId = null) {
      const current = phase.peek();
      if (current === 'entering' || current === 'exiting') return settled();
      if (current === 'os') {
        if (appId) handlers?.open?.(appId);
        return Promise.resolve();
      }
      const h = handlers;
      return run(
        'entering',
        () => h?.enter(appId),
        () => 'os',
        roomPhase,
      );
    },

    exitOS() {
      const current = phase.peek();
      if (current === 'entering' || current === 'exiting') return settled();
      if (current !== 'os') return Promise.resolve();
      const h = handlers;
      return run(
        'exiting',
        () => h?.exit(),
        roomPhase,
        () => 'os',
      );
    },

    registerTransitionHandlers(next) {
      handlers = next;
      return () => {
        if (handlers === next) handlers = null;
      };
    },
  };
}

/** The app-wide instance. Tests build their own with `createAppState()`. */
export const appState: AppState = createAppState();

export const {
  phase,
  roomStatus,
  busy,
  setRoomStatus,
  enterOS,
  exitOS,
  registerTransitionHandlers,
} = appState;
