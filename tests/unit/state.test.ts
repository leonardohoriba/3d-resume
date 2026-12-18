import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AppPhase,
  canTransition,
  createAppState,
  type TransitionHandlers,
} from '../../src/app/state.ts';

const PHASES: AppPhase[] = ['loading', 'room', 'entering', 'os', 'exiting'];

function deferred() {
  let resolve: () => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A machine whose room has loaded, with handlers whose promises the test settles. */
function setup() {
  const state = createAppState();
  state.setRoomStatus('ready');
  const enter = deferred();
  const exit = deferred();
  const handlers = {
    enter: vi.fn<TransitionHandlers['enter']>(() => enter.promise),
    exit: vi.fn<TransitionHandlers['exit']>(() => exit.promise),
    open: vi.fn<NonNullable<TransitionHandlers['open']>>(),
  };
  state.registerTransitionHandlers(handlers);
  return { state, handlers, enter, exit };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('canTransition', () => {
  it.each([
    ['loading', 'room'],
    ['loading', 'entering'],
    ['room', 'entering'],
    ['entering', 'os'],
    ['entering', 'room'],
    ['os', 'exiting'],
    ['exiting', 'room'],
    ['exiting', 'loading'],
    ['exiting', 'os'],
  ] as const)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    ['loading', 'os'],
    ['loading', 'exiting'],
    ['room', 'os'],
    ['room', 'exiting'],
    ['room', 'loading'],
    ['os', 'room'],
    ['os', 'entering'],
    ['os', 'loading'],
    ['entering', 'exiting'],
    ['exiting', 'entering'],
  ] as const)('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('never treats staying put as a transition', () => {
    for (const phase of PHASES) expect(canTransition(phase, phase), phase).toBe(false);
  });
});

describe('room status', () => {
  it('starts loading and moves to the room once the room is ready', () => {
    const state = createAppState();
    expect(state.phase.value).toBe('loading');
    expect(state.roomStatus.value).toBe('pending');
    state.setRoomStatus('ready');
    expect(state.phase.value).toBe('room');
  });

  it('also moves to the room when the room is unavailable (no WebGL)', () => {
    const state = createAppState();
    state.setRoomStatus('unavailable');
    expect(state.roomStatus.value).toBe('unavailable');
    expect(state.phase.value).toBe('room');
  });

  it('cannot go back to pending', () => {
    const state = createAppState();
    state.setRoomStatus('ready');
    expect(() => state.setRoomStatus('pending')).toThrow();
    state.setRoomStatus('unavailable');
    expect(state.phase.value).toBe('room');
  });
});

describe('enterOS and exitOS', () => {
  it('run through the registered handlers', async () => {
    const { state, handlers, enter, exit } = setup();

    const entering = state.enterOS('projects');
    expect(state.phase.value).toBe('entering');
    expect(state.busy.value).toBe(true);
    expect(handlers.enter).toHaveBeenCalledWith('projects');
    enter.resolve();
    await entering;
    expect(state.phase.value).toBe('os');
    expect(state.busy.value).toBe(false);

    const exiting = state.exitOS();
    expect(state.phase.value).toBe('exiting');
    exit.resolve();
    await exiting;
    expect(state.phase.value).toBe('room');
    expect(handlers.exit).toHaveBeenCalledTimes(1);
  });

  it('pass null when no app is requested', async () => {
    const { state, handlers, enter } = setup();
    const entering = state.enterOS();
    enter.resolve();
    await entering;
    expect(handlers.enter).toHaveBeenCalledWith(null);
  });

  it('are idempotent while entering', async () => {
    const { state, handlers, enter } = setup();
    const first = state.enterOS();
    const second = state.enterOS('skills');
    const exitDuringEnter = state.exitOS();
    expect(second).toBe(first);
    expect(exitDuringEnter).toBe(first);
    expect(handlers.enter).toHaveBeenCalledTimes(1);
    expect(handlers.exit).not.toHaveBeenCalled();
    enter.resolve();
    await first;
    expect(state.phase.value).toBe('os');
  });

  it('are idempotent while exiting', async () => {
    const { state, handlers, enter, exit } = setup();
    enter.resolve();
    await state.enterOS();
    const first = state.exitOS();
    expect(state.exitOS()).toBe(first);
    expect(state.enterOS('about')).toBe(first);
    expect(handlers.exit).toHaveBeenCalledTimes(1);
    expect(handlers.enter).toHaveBeenCalledTimes(1);
    exit.resolve();
    await first;
    expect(state.phase.value).toBe('room');
  });

  it('open an app without a transition when the desktop is already open', async () => {
    const { state, handlers, enter } = setup();
    enter.resolve();
    await state.enterOS();
    await state.enterOS('contact');
    expect(state.phase.value).toBe('os');
    expect(handlers.enter).toHaveBeenCalledTimes(1);
    expect(handlers.open).toHaveBeenCalledWith('contact');
  });

  it('do nothing when already where they lead', async () => {
    const { state, handlers } = setup();
    await state.exitOS();
    expect(state.phase.value).toBe('room');
    expect(handlers.exit).not.toHaveBeenCalled();
  });

  it('roll back to the room when entering fails', async () => {
    const { state, enter } = setup();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const entering = state.enterOS();
    enter.reject(new Error('desktop chunk failed to load'));
    await entering;
    expect(state.phase.value).toBe('room');
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('roll back to the desktop when exiting fails', async () => {
    const { state, enter, exit } = setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    enter.resolve();
    await state.enterOS();
    const exiting = state.exitOS();
    exit.reject(new Error('camera flight failed'));
    await exiting;
    expect(state.phase.value).toBe('os');
  });

  it('roll back when a handler throws synchronously', async () => {
    const state = createAppState();
    state.setRoomStatus('ready');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    state.registerTransitionHandlers({
      enter: () => {
        throw new Error('boom');
      },
      exit: () => {},
    });
    await state.enterOS();
    expect(state.phase.value).toBe('room');
  });

  it('complete on their own when no handlers are registered', async () => {
    const state = createAppState();
    state.setRoomStatus('ready');
    await state.enterOS();
    expect(state.phase.value).toBe('os');
    await state.exitOS();
    expect(state.phase.value).toBe('room');
  });

  it('let a deep link enter while the room loads, and exit back to loading', async () => {
    const state = createAppState();
    await state.enterOS('projects');
    expect(state.phase.value).toBe('os');
    await state.exitOS();
    expect(state.phase.value).toBe('loading');
    state.setRoomStatus('ready');
    expect(state.phase.value).toBe('room');
  });

  it('exit to the room when it finished loading while the desktop was open', async () => {
    const state = createAppState();
    await state.enterOS();
    state.setRoomStatus('ready');
    expect(state.phase.value).toBe('os');
    await state.exitOS();
    expect(state.phase.value).toBe('room');
  });
});

describe('registerTransitionHandlers', () => {
  it('returns a function that removes only its own handlers', async () => {
    const state = createAppState();
    state.setRoomStatus('ready');
    const first = { enter: vi.fn(), exit: vi.fn() };
    const second = { enter: vi.fn(), exit: vi.fn() };
    const removeFirst = state.registerTransitionHandlers(first);
    state.registerTransitionHandlers(second);
    removeFirst();
    await state.enterOS();
    expect(first.enter).not.toHaveBeenCalled();
    expect(second.enter).toHaveBeenCalledTimes(1);
  });
});
