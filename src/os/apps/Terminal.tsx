import '../styles/apps-terminal.css';

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ui } from '../../content/ui-strings';
import { useOS } from '../context';
import { cx } from '../util';
import {
  type CommandContext,
  complete,
  type Effect,
  type Line,
  run,
  type Span,
  type Tone,
  welcome,
} from './terminal/commands';
import { CommandHistory } from './terminal/history';
import type { AppProps } from './types';

/** One block of the transcript: the command line as typed (none for the banner) and its output. */
interface Entry {
  readonly id: number;
  readonly command: string | null;
  readonly lines: readonly Line[];
}

/** The transcript keeps this many entries; older ones scroll away for good. */
const MAX_ENTRIES = 200;

/**
 * Characters a monospace font draws one column wide. Past them (emoji, CJK...) the drawn block
 * caret could drift, so the input falls back to the browser's own caret.
 */
const ONE_COLUMN = /^[ -ɏ‐-‧]*$/;

const TONE_CLASS: Record<Tone, string> = {
  accent: 'lh-term__accent',
  key: 'lh-term__key',
  heading: 'lh-term__heading',
  strong: 'lh-term__strong',
  muted: 'lh-term__muted',
  error: 'lh-term__error',
};

function Spans({ spans }: { spans: readonly Span[] }) {
  return (
    <>
      {spans.map((s, i) => {
        const tone = s.tone ? TONE_CLASS[s.tone] : undefined;
        if (s.href) {
          return (
            <a
              key={i}
              href={s.href}
              class={tone}
              target={s.external ? '_blank' : undefined}
              rel={s.external ? 'noopener noreferrer' : undefined}
            >
              {s.text}
            </a>
          );
        }
        return tone ? (
          <span key={i} class={tone}>
            {s.text}
          </span>
        ) : (
          s.text
        );
      })}
    </>
  );
}

function OutputLine({ line }: { line: Line }) {
  const indent = line.indent ? { paddingLeft: `${line.indent}ch` } : undefined;
  if (line.kind === 'row') {
    return (
      <div
        class={cx('lh-term__row', line.keyWidth > 16 && 'lh-term__row--wide')}
        style={{ ...indent, '--key-w': `${line.keyWidth}ch` }}
      >
        <span class="lh-term__cell">
          <Spans spans={line.key} />
        </span>{' '}
        <span class="lh-term__cell">
          <Spans spans={line.value} />
        </span>
      </div>
    );
  }
  if (line.art) {
    return (
      <div class={`lh-term__art lh-term__art--${line.art}`} aria-hidden="true">
        <Spans spans={line.spans} />
      </div>
    );
  }
  return (
    <p class="lh-term__line" style={indent}>
      <Spans spans={line.spans} />
    </p>
  );
}

/** `leonardo@room ~ %`, colored part by part. Decorative: the input has its own label. */
function Prompt() {
  const p = ui.terminal.prompt;
  return (
    <span class="lh-term__prompt" aria-hidden="true">
      <span class="lh-term__user">
        {p.user}@{p.host}
      </span>{' '}
      <span class="lh-term__path">{p.path}</span> <span class="lh-term__symbol">{p.symbol}</span>
    </span>
  );
}

/**
 * The Terminal app: a small shell over the site's content. Type `help` to list the commands.
 *
 * Keys: Enter runs the line, Tab completes, Up and Down walk the history, Ctrl+L clears the
 * screen, Ctrl+C cancels the line (or copies, when text in the line is selected), and Esc clears
 * the line. On an empty line Esc is left to the window, which moves focus out of the input and,
 * on a second press, closes the window: Tab completes here, so Esc (or Shift+Tab) is the
 * keyboard's way out.
 */
export default function Terminal({ windowId, compact, openApp }: AppProps) {
  const os = useOS();
  const { settings } = os;
  const inputId = `${windowId}-term-input`;
  const hintId = `${windowId}-term-hint`;

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<CommandHistory | null>(null);
  historyRef.current ??= new CommandHistory();
  const nextId = useRef(1);
  /** Set when Esc on an empty line hands focus to the window, so it is not pulled back. */
  const leaving = useRef(false);
  /** Set when a line was replaced (history, completion), to put the caret at its end. */
  const caretToEnd = useRef(false);

  const [entries, setEntries] = useState<readonly Entry[]>(() => [
    { id: 0, command: null, lines: welcome() },
  ]);
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState({ index: 0, scroll: 0, collapsed: true });

  const syncCaret = () => {
    const input = inputRef.current;
    if (!input) return;
    const index = input.selectionStart ?? input.value.length;
    const collapsed = index === (input.selectionEnd ?? index);
    const scroll = input.scrollLeft;
    setCaret((c) =>
      c.index === index && c.scroll === scroll && c.collapsed === collapsed
        ? c
        : { index, scroll, collapsed },
    );
  };

  const focusInput = () => inputRef.current?.focus({ preventScroll: true });

  const append = (command: string | null, lines: readonly Line[]) => {
    const entry: Entry = { id: nextId.current++, command, lines };
    setEntries((list) => [...list, entry].slice(-MAX_ENTRIES));
  };

  const replaceLine = (line: string) => {
    caretToEnd.current = true;
    setValue(line);
  };

  const apply = (effect: Effect | undefined) => {
    switch (effect?.type) {
      case 'clear':
        setEntries([]);
        break;
      case 'open-app':
        openApp(effect.appId);
        break;
      case 'open-url':
        window.open(effect.href, '_blank', 'noopener');
        break;
      case 'theme':
        settings.theme.value = effect.theme;
        break;
      case 'sound':
        settings.muted.value = effect.muted;
        break;
      case 'exit':
        os.exit();
        break;
    }
  };

  const submit = () => {
    const line = value;
    const history = historyRef.current as CommandHistory;
    setValue('');
    history.push(line);
    if (line.trim() === '') {
      append(line, []);
      return;
    }
    const ctx: CommandContext = {
      history: history.entries,
      now: new Date(),
      theme: settings.theme.peek(),
      resolvedTheme: settings.resolvedTheme.peek(),
      muted: settings.muted.peek(),
    };
    const result = run(line, ctx);
    if (result.effect?.type !== 'clear') append(line, result.lines);
    apply(result.effect);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const input = event.currentTarget as HTMLInputElement;
    const history = historyRef.current as CommandHistory;
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
    const key = event.key;

    if (key === 'Enter' && plain && !event.shiftKey) {
      if (event.isComposing) return;
      event.preventDefault();
      submit();
    } else if (key === 'Tab' && plain && !event.shiftKey) {
      event.preventDefault();
      if (input.selectionStart !== value.length || input.selectionEnd !== value.length) return;
      const completion = complete(value);
      if (completion.options.length > 0) {
        append(value, [
          { kind: 'text', spans: [{ text: completion.options.join('  '), tone: 'accent' }] },
        ]);
      } else if (completion.value !== value) {
        replaceLine(completion.value);
      }
    } else if (key === 'ArrowUp' && plain) {
      event.preventDefault();
      const previous = history.back(value);
      if (previous !== null) replaceLine(previous);
    } else if (key === 'ArrowDown' && plain) {
      event.preventDefault();
      const next = history.forward();
      if (next !== null) replaceLine(next);
    } else if (key === 'Escape') {
      if (value === '') {
        // Nothing to clear: the window moves focus out of the input (see above).
        leaving.current = true;
        setTimeout(() => {
          leaving.current = false;
        }, 0);
        return;
      }
      event.preventDefault();
      history.reset();
      setValue('');
    } else if (event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = key.toLowerCase();
      if (letter === 'l') {
        event.preventDefault();
        setEntries([]);
      } else if (letter === 'c' && input.selectionStart === input.selectionEnd) {
        event.preventDefault();
        append(`${value}^C`, []);
        history.reset();
        setValue('');
      }
    }
  };

  // The window took focus (its title bar was clicked, the dock or a menu focused it): hand it to
  // the input, unless Esc just moved it there on purpose. A click on the title bar of a window
  // that already has focus moves no focus, so clicks hand it over too. Clicks inside the terminal
  // focus the terminal itself (see onClick), so they never land here.
  useEffect(() => {
    const win = document.getElementById(windowId);
    if (!win) return;
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== win || leaving.current) return;
      focusInput();
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target || rootRef.current?.contains(target) || target.closest('button, a')) return;
      focusInput();
    };
    win.addEventListener('focusin', onFocusIn);
    win.addEventListener('click', onClick);
    // The window was focused while this app's code was still loading.
    if (document.activeElement === win) focusInput();
    return () => {
      win.removeEventListener('focusin', onFocusIn);
      win.removeEventListener('click', onClick);
    };
  }, [windowId]);

  useEffect(() => {
    const onSelectionChange = () => {
      if (document.activeElement === inputRef.current) syncCaret();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  // A replaced line puts the caret at its end, and every render re-reads where the caret is.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input && caretToEnd.current) {
      caretToEnd.current = false;
      input.setSelectionRange(value.length, value.length);
      input.scrollLeft = input.scrollWidth;
    }
    syncCaret();
  }, [value]);

  // The on-screen keyboard shrinks the page (or the visual viewport) while the prompt has focus:
  // scroll the prompt back into view, above the keyboard.
  useEffect(() => {
    const keepPromptInView = () => {
      const root = rootRef.current;
      if (root && document.activeElement === inputRef.current) root.scrollTop = root.scrollHeight;
    };
    const visual = window.visualViewport;
    window.addEventListener('resize', keepPromptInView);
    visual?.addEventListener('resize', keepPromptInView);
    return () => {
      window.removeEventListener('resize', keepPromptInView);
      visual?.removeEventListener('resize', keepPromptInView);
    };
  }, []);

  // New output: show the bottom, where the prompt is.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root) root.scrollTop = root.scrollHeight;
  }, [entries]);

  const drawnCaret = ONE_COLUMN.test(value.slice(0, caret.index + 1));

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click on the output focuses the input, a pointer convenience; keyboard users are already in the input.
    // biome-ignore lint/a11y/useKeyWithClickEvents: same: the input handles every key.
    <div
      ref={rootRef}
      class={cx('lh-term', compact && 'is-compact')}
      // Focusable so a click on the output keeps focus here instead of the window.
      tabIndex={-1}
      onClick={() => {
        // Selecting output text to copy it must not move the focus.
        const selection = document.getSelection();
        if (!selection || selection.isCollapsed) focusInput();
      }}
    >
      <div class="lh-term__log" role="log" aria-live="polite" aria-label={ui.terminal.outputLabel}>
        {entries.map((entry) => (
          <div key={entry.id} class={cx('lh-term__entry', entry.lines.length > 0 && 'has-output')}>
            {entry.command !== null && (
              <p class="lh-term__line lh-term__echo">
                <span class="lh-sr-only">{ui.terminal.ranCommand} </span>
                <Prompt /> <span class="lh-term__typed">{entry.command}</span>
              </p>
            )}
            {entry.lines.map((line, i) => (
              <OutputLine key={i} line={line} />
            ))}
          </div>
        ))}
      </div>
      <div class="lh-term__input-row">
        <label for={inputId} class="lh-term__label">
          <span class="lh-sr-only">{ui.terminal.inputLabel}</span>
          <Prompt />
        </label>
        <span class="lh-term__field">
          <input
            ref={inputRef}
            id={inputId}
            class={cx('lh-term__input', drawnCaret && 'has-drawn-caret')}
            type="text"
            value={value}
            aria-describedby={hintId}
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck={false}
            enterKeyHint="enter"
            onInput={(event) => setValue((event.currentTarget as HTMLInputElement).value)}
            onKeyDown={onKeyDown}
            onKeyUp={syncCaret}
            onClick={syncCaret}
            onSelect={syncCaret}
            onScroll={syncCaret}
            onFocus={() => {
              setFocused(true);
              syncCaret();
            }}
            onBlur={() => setFocused(false)}
          />
          {drawnCaret && caret.collapsed && (
            <span
              // A new key restarts the blink, so the caret stays solid while typing.
              key={`${caret.index}:${value.length}`}
              class={cx('lh-term__caret', focused && 'is-active')}
              style={{ left: `calc(${caret.index}ch - ${caret.scroll}px)` }}
              aria-hidden="true"
            />
          )}
        </span>
        <span id={hintId} class="lh-sr-only">
          {ui.terminal.inputHint}
        </span>
      </div>
    </div>
  );
}
