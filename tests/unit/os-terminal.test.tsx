import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettings, type Settings } from '../../src/app/settings.ts';
import { profile, ui } from '../../src/content/index.ts';
import Terminal from '../../src/os/apps/Terminal.tsx';
import { OSContext, type OSContextValue } from '../../src/os/context.ts';
import type { VisitStorage } from '../../src/os/firstVisit.ts';
import { mountOS, type OSHandle } from '../../src/os/index.tsx';

/** Lets pending renders, effects and `focusSoon` timeouts run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

async function until(check: () => void, timeout = 2000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
      await settle();
    }
  }
}

interface KeyOptions {
  ctrlKey?: boolean;
  shiftKey?: boolean;
}

function press(target: EventTarget, key: string, options: KeyOptions = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(event);
  return event;
}

describe('Terminal', () => {
  let win: HTMLElement;
  let settings: Settings;
  let exit: ReturnType<typeof vi.fn<() => void>>;
  let openApp: ReturnType<typeof vi.fn<(appId: string) => void>>;

  const input = () => win.querySelector<HTMLInputElement>('input') as HTMLInputElement;
  const log = () => win.querySelector<HTMLElement>('[role="log"]') as HTMLElement;

  async function type(text: string): Promise<void> {
    const field = input();
    field.value = text;
    field.setSelectionRange(text.length, text.length);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  }

  async function runCommand(text: string): Promise<KeyboardEvent> {
    await type(text);
    const event = press(input(), 'Enter');
    await settle();
    return event;
  }

  beforeEach(async () => {
    settings = createSettings({ storage: null, matchMedia: null });
    exit = vi.fn<() => void>();
    openApp = vi.fn<(appId: string) => void>();
    const ctx = { settings, exit } as unknown as OSContextValue;
    win = document.createElement('section');
    win.id = 'win-terminal';
    win.tabIndex = -1;
    document.body.append(win);
    render(
      <OSContext.Provider value={ctx}>
        <Terminal appId="terminal" windowId="win-terminal" compact={false} openApp={openApp} />
      </OSContext.Provider>,
      win,
    );
    await settle();
  });

  afterEach(() => {
    render(null, win);
    win.remove();
    settings.dispose();
    vi.restoreAllMocks();
  });

  it('renders the banner, a labelled input and a polite log', () => {
    expect(log().getAttribute('aria-live')).toBe('polite');
    expect(log().getAttribute('aria-label')).toBe(ui.terminal.outputLabel);
    expect(log().textContent).toContain(ui.terminal.welcome.greeting);
    expect(log().textContent).toContain("Type 'help'");

    const field = input();
    expect(field.id).toBe('win-terminal-term-input');
    const label = win.querySelector(`label[for="${field.id}"]`);
    expect(label?.textContent).toContain(ui.terminal.inputLabel);
    const hint = document.getElementById(field.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe(ui.terminal.inputHint);
  });

  it('runs a typed command and echoes it with its output', async () => {
    const event = await runCommand('whoami');
    expect(event.defaultPrevented).toBe(true);
    expect(input().value).toBe('');
    const text = log().textContent ?? '';
    expect(text).toContain('whoami');
    expect(text).toContain(profile.name);
    expect(text).toContain(profile.headline);
  });

  it('answers an unknown command', async () => {
    await runCommand('nope');
    expect(log().textContent).toContain("command not found: nope. Type 'help'.");
  });

  it('renders links as real anchors', async () => {
    await runCommand('contact');
    const anchors = Array.from(log().querySelectorAll('a'));
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual([
      `mailto:${profile.email}`,
      profile.links.linkedin,
      profile.links.github,
    ]);
    expect(anchors[1]?.getAttribute('target')).toBe('_blank');
    expect(anchors[1]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchors[0]?.hasAttribute('target')).toBe(false);
  });

  it('walks the history with Up and Down, keeping the line being typed', async () => {
    await runCommand('whoami');
    await runCommand('about');
    await type('ec');

    expect(press(input(), 'ArrowUp').defaultPrevented).toBe(true);
    await settle();
    expect(input().value).toBe('about');
    press(input(), 'ArrowUp');
    await settle();
    expect(input().value).toBe('whoami');
    press(input(), 'ArrowUp');
    await settle();
    expect(input().value).toBe('whoami');
    press(input(), 'ArrowDown');
    await settle();
    expect(input().value).toBe('about');
    press(input(), 'ArrowDown');
    await settle();
    expect(input().value).toBe('ec');
  });

  it('completes with Tab, and lists the candidates when ambiguous', async () => {
    await type('he');
    expect(press(input(), 'Tab').defaultPrevented).toBe(true);
    await settle();
    expect(input().value).toBe('help ');

    await type('open ');
    press(input(), 'Tab');
    await settle();
    expect(input().value).toBe('open ');
    expect(log().textContent).toContain('about  experience  projects');
  });

  it('leaves Shift+Tab alone, so focus can leave the input', async () => {
    await type('he');
    expect(press(input(), 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
  });

  it('Esc clears the line with preventDefault, and leaves an empty line to the window', async () => {
    await type('some text');
    const first = press(input(), 'Escape');
    expect(first.defaultPrevented).toBe(true);
    await settle();
    expect(input().value).toBe('');

    const second = press(input(), 'Escape');
    expect(second.defaultPrevented).toBe(false);
  });

  it('Ctrl+C cancels the line and Ctrl+L clears the screen', async () => {
    await type('half a comm');
    expect(press(input(), 'c', { ctrlKey: true }).defaultPrevented).toBe(true);
    await settle();
    expect(input().value).toBe('');
    expect(log().textContent).toContain('half a comm^C');

    expect(press(input(), 'l', { ctrlKey: true }).defaultPrevented).toBe(true);
    await settle();
    expect(log().textContent).toBe('');
  });

  it('Ctrl+C copies instead when text in the line is selected', async () => {
    await type('keep me');
    input().setSelectionRange(0, 4);
    expect(press(input(), 'c', { ctrlKey: true }).defaultPrevented).toBe(false);
    await settle();
    expect(input().value).toBe('keep me');
  });

  it('clear empties the screen', async () => {
    await runCommand('help');
    await runCommand('clear');
    expect(log().textContent).toBe('');
  });

  it('open, theme, sound, resume and exit reach the desktop', async () => {
    await runCommand('open projects');
    expect(openApp).toHaveBeenCalledWith('projects');

    await runCommand('theme dark');
    expect(settings.theme.value).toBe('dark');
    await runCommand('sound off');
    expect(settings.muted.value).toBe(true);

    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await runCommand('resume');
    expect(open).toHaveBeenCalledWith(profile.resumeUrl ?? '/resume/', '_blank', 'noopener');

    await runCommand('exit');
    expect(exit).toHaveBeenCalledTimes(1);
    expect(log().textContent).toContain(ui.terminal.exit);
  });

  it('history lists what ran in this terminal', async () => {
    await runCommand('whoami');
    await runCommand('date');
    await runCommand('history');
    const text = log().textContent ?? '';
    expect(text).toMatch(/1\s+whoami/);
    expect(text).toMatch(/2\s+date/);
    expect(text).toMatch(/3\s+history/);
  });

  it('moves focus to the input when the window is focused', async () => {
    input().blur();
    win.focus();
    await settle();
    expect(document.activeElement).toBe(input());
  });

  it('a click on the output focuses the input', async () => {
    input().blur();
    log().click();
    await settle();
    expect(document.activeElement).toBe(input());
  });
});

class MemoryStorage implements VisitStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

describe('Terminal in the desktop', () => {
  let container: HTMLElement;
  let os: OSHandle;
  let onExit: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    onExit = vi.fn<() => void>();
    os = mountOS(container, {
      onExit,
      settings: createSettings({ storage: null, matchMedia: null }),
      storage: new MemoryStorage(),
    });
  });

  afterEach(() => {
    os.unmount();
    container.remove();
  });

  const terminalWindow = () => container.querySelector<HTMLElement>('#win-terminal');
  const field = () => container.querySelector<HTMLInputElement>('#win-terminal input');

  it('opens focused on the input; Esc clears the line before it closes the window', async () => {
    await os.show('terminal');
    await until(() => expect(document.activeElement).toBe(field()));

    const input = field() as HTMLInputElement;
    input.value = 'whoami';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();

    // Esc with text: the line clears and the window stays.
    press(input, 'Escape');
    await settle();
    expect(input.value).toBe('');
    expect(terminalWindow()).not.toBeNull();
    expect(document.activeElement).toBe(input);

    // Esc on an empty line: focus leaves the input for the window, which stays open...
    press(input, 'Escape');
    await settle();
    expect(document.activeElement).toBe(terminalWindow());
    expect(terminalWindow()).not.toBeNull();

    // ...and the next Esc closes it.
    press(terminalWindow() as HTMLElement, 'Escape');
    await settle();
    expect(terminalWindow()).toBeNull();
  });

  it('exit leaves the desktop through onExit', async () => {
    await os.show('terminal');
    await until(() => expect(field()).not.toBeNull());
    const input = field() as HTMLInputElement;
    input.value = 'exit';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    press(input, 'Enter');
    await settle();
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
