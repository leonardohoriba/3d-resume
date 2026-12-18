/**
 * The Terminal's command engine: a tokenizer, the command registry, tab completion and the
 * welcome banner. It is pure: a command returns structured lines plus at most one effect (open an
 * app, switch the theme, leave the desktop...), and the Terminal component applies the effect.
 * Tests run it without a DOM.
 *
 * Everything it prints comes from `src/content`: data from the content files, labels from
 * `ui.terminal`. It never prints a phone number.
 */

import { APP_IDS, type AppId, isAppId } from '../../../app/apps';
import {
  isThemePreference,
  type ResolvedTheme,
  THEME_PREFERENCES,
  type ThemePreference,
} from '../../../app/settings';
import { site } from '../../../app/site';
import {
  displayUrl,
  education,
  experience,
  formatPeriod,
  profile,
  projects,
  skills,
  ui,
} from '../../../content';

const t = ui.terminal;

// ---------------------------------------------------------------------------------------------
// Output model

/** How a span of text looks. The component maps each tone to a color. */
export type Tone = 'accent' | 'key' | 'heading' | 'strong' | 'muted' | 'error';

export interface Span {
  readonly text: string;
  readonly tone?: Tone;
  /** Makes the span a link. */
  readonly href?: string;
  /** Opens the link in a new tab. */
  readonly external?: boolean;
}

export interface TextLine {
  readonly kind: 'text';
  /** No spans is an empty line. */
  readonly spans: readonly Span[];
  /** Left indent in characters; wrapped text keeps it. */
  readonly indent?: number;
  /**
   * ASCII art: keeps its shape, never wraps, and is hidden from screen readers. `solid` art is
   * drawn with block characters, set tight so they join up; `line` art with strokes.
   */
  readonly art?: 'solid' | 'line';
}

/** A key and a value in two columns, like `help` and `contact` print them. */
export interface RowLine {
  readonly kind: 'row';
  readonly key: readonly Span[];
  readonly value: readonly Span[];
  /** Width of the key column in characters, the same for every row of a block. */
  readonly keyWidth: number;
  readonly indent?: number;
}

export type Line = TextLine | RowLine;

/** What a command asks the desktop to do, besides printing. */
export type Effect =
  | { readonly type: 'clear' }
  | { readonly type: 'open-app'; readonly appId: AppId }
  | { readonly type: 'open-url'; readonly href: string }
  | { readonly type: 'theme'; readonly theme: ThemePreference }
  | { readonly type: 'sound'; readonly muted: boolean }
  | { readonly type: 'exit' };

export interface CommandResult {
  readonly lines: readonly Line[];
  readonly effect?: Effect;
}

/** What commands may read. The component builds it from the desktop's state. */
export interface CommandContext {
  /** Commands run so far, oldest first, including the current one. */
  readonly history: readonly string[];
  readonly now: Date;
  readonly theme: ThemePreference;
  readonly resolvedTheme: ResolvedTheme;
  readonly muted: boolean;
}

/** The text of a line, as a visitor would copy it. */
export function lineText(line: Line): string {
  const join = (spans: readonly Span[]) => spans.map((span) => span.text).join('');
  const pad = ' '.repeat(line.indent ?? 0);
  if (line.kind === 'text') return pad + join(line.spans);
  return pad + join(line.key).padEnd(line.keyWidth) + join(line.value);
}

// ---------------------------------------------------------------------------------------------
// Line builders

const span = (text: string, tone?: Tone): Span => (tone ? { text, tone } : { text });

const link = (text: string, href: string): Span => ({
  text,
  href,
  external: !href.startsWith('mailto:'),
});

const text = (...spans: Span[]): TextLine => ({ kind: 'text', spans });

const indented = (indent: number, ...spans: Span[]): TextLine => ({ kind: 'text', spans, indent });

const blank = (): TextLine => ({ kind: 'text', spans: [] });

/** Rows that share one key column, two characters wider than the longest key. */
function rows(entries: [key: Span[], value: Span[]][], indent?: number): RowLine[] {
  const width = Math.max(0, ...entries.map(([key]) => key.reduce((n, s) => n + s.text.length, 0)));
  return entries.map(([key, value]) => ({
    kind: 'row',
    key,
    value,
    keyWidth: width + 2,
    ...(indent ? { indent } : {}),
  }));
}

/** A quote that opens after a space or a parenthesis and closes before one or punctuation. */
const QUOTED_COMMAND = /(^|[\s(])('[^'\s][^']*')(?=$|[\s.,;:!?)])/g;

/**
 * Splits a message into spans, showing each `'quoted command'` in the accent tone (quotes kept,
 * so the text stays the same). Apostrophes inside words (`I'm`) are left alone.
 */
export function rich(message: string, tone?: Tone): Span[] {
  const spans: Span[] = [];
  let last = 0;
  for (const match of message.matchAll(QUOTED_COMMAND)) {
    const start = (match.index ?? 0) + (match[1]?.length ?? 0);
    const quoted = match[2] ?? '';
    if (start > last) spans.push(span(message.slice(last, start), tone));
    spans.push(span(quoted, 'accent'));
    last = start + quoted.length;
  }
  if (last < message.length) spans.push(span(message.slice(last), tone));
  return spans;
}

const error = (message: string): TextLine => text(...rich(message, 'error'));
const hint = (message: string): TextLine => text(...rich(message, 'muted'));

// ---------------------------------------------------------------------------------------------
// Tokenizer

/**
 * Splits a command line into words, shell style: runs of spaces separate words, single quotes
 * keep everything literally, double quotes keep spaces and honor `\"` and `\\`, and a backslash
 * outside quotes escapes the next character. Quoted parts next to other text join it
 * (`a"b c"` is `ab c`). An unclosed quote runs to the end of the line.
 */
export function tokenize(input: string): string[] {
  const words: string[] = [];
  let word = '';
  let inWord = false;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i] as string;
    if (quote === "'") {
      if (ch === "'") quote = null;
      else word += ch;
    } else if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === '\\' && (input[i + 1] === '"' || input[i + 1] === '\\')) word += input[++i];
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      inWord = true;
    } else if (ch === '\\' && i + 1 < input.length) {
      word += input[++i];
      inWord = true;
    } else if (/\s/.test(ch)) {
      if (inWord) words.push(word);
      word = '';
      inWord = false;
    } else {
      word += ch;
      inWord = true;
    }
  }
  if (inWord) words.push(word);
  return words;
}

// ---------------------------------------------------------------------------------------------
// Commands

interface Command {
  readonly name: string;
  /** Other names that run it, like `exp` for `experience`. Not offered by completion. */
  readonly aliases?: readonly string[];
  /** Argument syntax for `help` and usage messages, like `<id>`. */
  readonly args?: string;
  /** The one-line summary in `help`. Hidden commands (the easter eggs) have none. */
  readonly summary?: string;
  /** Completion candidates for the first argument. */
  readonly options?: () => readonly string[];
  run(args: readonly string[], ctx: CommandContext): CommandResult;
}

const syntax = (command: Command) =>
  command.args ? `${command.name} ${command.args}` : command.name;

const say = (...lines: Line[]): CommandResult => ({ lines });

/** Topics `ls` lists: commands that print a part of the site's content. */
const TOPICS = ['about', 'experience', 'projects', 'skills', 'education', 'contact'] as const;

const SOUND_STATES = ['on', 'off'] as const;

function appTitle(appId: AppId): string {
  return ui.apps[appId];
}

function appsLine(): TextLine {
  return text(span(`${t.open.apps} `, 'muted'), span(APP_IDS.join('  '), 'accent'));
}

function whoami(): CommandResult {
  return say(
    text(span(profile.name, 'strong')),
    text(span(profile.headline)),
    text(span(profile.location, 'muted')),
  );
}

function about(): CommandResult {
  return say(text(span(profile.summary)), blank(), hint(t.about.more));
}

function experienceLines(): CommandResult {
  const lines: Line[] = [];
  // One key column for every company, so the dates line up down the whole list.
  const width = Math.max(...experience.flatMap((job) => job.roles.map((r) => r.title.length))) + 2;
  experience.forEach((job, index) => {
    if (index > 0) lines.push(blank());
    lines.push(text(span(job.company, 'heading'), span(` · ${job.companyNote}`, 'muted')));
    for (const role of job.roles) {
      lines.push({
        kind: 'row',
        key: [span(role.title)],
        value: [span(formatPeriod(role.start, role.end), 'muted')],
        keyWidth: width,
        indent: 2,
      });
    }
  });
  lines.push(blank(), hint(t.experience.more));
  return { lines };
}

function projectList(): CommandResult {
  const lines: Line[] = [];
  const groups = [
    { title: ui.projectsApp.featured, items: projects.filter((p) => p.featured) },
    { title: ui.projectsApp.more, items: projects.filter((p) => !p.featured) },
  ].filter((group) => group.items.length > 0);
  const width = Math.max(...projects.map((p) => p.id.length)) + 2;
  groups.forEach((group, index) => {
    if (index > 0) lines.push(blank());
    lines.push(text(span(group.title, 'heading')));
    for (const p of group.items) {
      lines.push({
        kind: 'row',
        key: [span(p.id, 'key')],
        value: [span(p.title), span(` · ${p.org}`, 'muted')],
        keyWidth: width,
        indent: 2,
      });
    }
  });
  const example = projects[0]?.id ?? 'id';
  lines.push(blank(), hint(t.projects.more(example)));
  return { lines };
}

function projectDetail(args: readonly string[]): CommandResult {
  const id = args[0];
  if (!id) return say(error(t.usage('project <id>')), hint(t.projects.missing));
  const p = projects.find((candidate) => candidate.id === id.toLowerCase());
  if (!p) return say(error(t.projects.unknown(id)), hint(t.projects.missing));

  const details: [Span[], Span[]][] = [
    [[span(ui.projectsApp.impact, 'heading')], [span(p.impact)]],
  ];
  if (p.stack.length > 0) {
    details.push([[span(ui.projectsApp.stack, 'heading')], [span(p.stack.join(', '))]]);
  }
  if (p.links && p.links.length > 0) {
    const links: Span[] = [];
    p.links.forEach((l, i) => {
      if (i > 0) links.push(span(', '));
      links.push(link(l.label, l.url));
    });
    details.push([[span(t.projects.links, 'heading')], links]);
  }
  return say(
    text(span(p.title, 'strong')),
    text(span(`${p.org} · ${formatPeriod(p.period.start, p.period.end)}`, 'muted')),
    blank(),
    text(span(p.summary)),
    blank(),
    ...rows(details),
  );
}

function skillLines(): CommandResult {
  const lines: Line[] = [];
  for (const group of skills) {
    lines.push(text(span(group.label, 'heading')), indented(2, span(group.items.join(', '))));
  }
  lines.push(
    text(span(t.skills.languages, 'heading')),
    indented(2, span(profile.languages.map((lang) => `${lang.name} (${lang.level})`).join(', '))),
  );
  return { lines };
}

function educationLines(): CommandResult {
  const lines: Line[] = [];
  education.forEach((entry, index) => {
    if (index > 0) lines.push(blank());
    const name = entry.shortName ? `${entry.institution} (${entry.shortName})` : entry.institution;
    lines.push(
      text(span(name, 'heading')),
      indented(2, span(`${entry.credential}, ${entry.field}`)),
      indented(2, span(formatPeriod(entry.start, entry.end), 'muted')),
    );
    if (entry.note) lines.push(indented(2, span(entry.note, 'muted')));
  });
  return { lines };
}

function contact(): CommandResult {
  return say(
    ...rows([
      [[span(ui.contact.email, 'heading')], [link(profile.email, `mailto:${profile.email}`)]],
      [
        [span(ui.contact.linkedin, 'heading')],
        [link(displayUrl(profile.links.linkedin), profile.links.linkedin)],
      ],
      [
        [span(ui.contact.github, 'heading')],
        [link(displayUrl(profile.links.github), profile.links.github)],
      ],
    ]),
  );
}

function resume(): CommandResult {
  const { resumeUrl } = profile;
  const href = resumeUrl ?? site.pages.resume.path;
  const label = resumeUrl ? displayUrl(resumeUrl) : ui.resume.printable;
  return {
    lines: [
      text(span(t.resume.opening)),
      text(span(`${t.resume.fallback} `, 'muted'), link(label, href)),
    ],
    effect: { type: 'open-url', href },
  };
}

function open(args: readonly string[]): CommandResult {
  const name = args[0];
  if (!name) return say(error(t.usage('open <app>')), appsLine());
  const appId = name.toLowerCase();
  if (!isAppId(appId)) return say(error(t.open.unknown(name)), appsLine());
  if (appId === 'terminal') return say(text(span(t.open.self)));
  return {
    lines: [text(span(t.open.opening(appTitle(appId))))],
    effect: { type: 'open-app', appId },
  };
}

function theme(args: readonly string[], ctx: CommandContext): CommandResult {
  const value = args[0]?.toLowerCase();
  if (value === undefined) {
    return say(text(span(t.theme.current(ctx.theme, ctx.resolvedTheme))), hint(t.theme.hint));
  }
  if (!isThemePreference(value)) return say(error(t.usage(`theme ${THEME_PREFERENCES.join('|')}`)));
  return {
    lines: [text(span(value === 'auto' ? t.theme.setAuto : t.theme.set(value)))],
    effect: { type: 'theme', theme: value },
  };
}

function sound(args: readonly string[], ctx: CommandContext): CommandResult {
  const value = args[0]?.toLowerCase();
  if (value === undefined) {
    return say(
      text(span(ctx.muted ? t.sound.off : t.sound.on)),
      hint(t.sound.hint(ctx.muted ? 'on' : 'off')),
    );
  }
  if (value !== 'on' && value !== 'off')
    return say(error(t.usage(`sound ${SOUND_STATES.join('|')}`)));
  const muted = value === 'off';
  return {
    lines: [text(span(muted ? t.sound.turnedOff : t.sound.turnedOn))],
    effect: { type: 'sound', muted },
  };
}

function history(_args: readonly string[], ctx: CommandContext): CommandResult {
  if (ctx.history.length === 0) return say(text(span(t.history.empty, 'muted')));
  const width = String(ctx.history.length).length;
  return {
    lines: ctx.history.map((command, index) =>
      text(span(`${String(index + 1).padStart(width + 2)}  `, 'muted'), span(command)),
    ),
  };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `Sun Nov 29 22:15:03 2026`, in the visitor's time zone, without `Intl`. */
export function formatClock(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const time = `${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
  return `${DAYS[now.getDay()]} ${MONTHS[now.getMonth()]} ${two(now.getDate())} ${time} ${now.getFullYear()}`;
}

/** A coffee cup, drawn for this terminal. Rows are padded to one width. */
const COFFEE_ART = [
  '    ) ) )    ',
  '   ( ( (     ',
  '  .-------.  ',
  '  |       |-.',
  '  |       | |',
  "  |       |-'",
  "  '-------'  ",
];

/** The registry, in the order `help` lists it. */
const COMMANDS: readonly Command[] = [
  {
    name: 'help',
    args: '[command]',
    summary: t.commands.help,
    options: () => visibleNames(),
    run: (args) => (args[0] ? helpFor(args[0]) : help()),
  },
  { name: 'whoami', summary: t.commands.whoami, run: whoami },
  { name: 'about', summary: t.commands.about, run: about },
  {
    name: 'experience',
    aliases: ['exp'],
    summary: t.commands.experience,
    run: experienceLines,
  },
  { name: 'projects', summary: t.commands.projects, run: projectList },
  {
    name: 'project',
    args: '<id>',
    summary: t.commands.project,
    options: () => projects.map((p) => p.id),
    run: projectDetail,
  },
  { name: 'skills', summary: t.commands.skills, run: skillLines },
  { name: 'education', summary: t.commands.education, run: educationLines },
  { name: 'contact', summary: t.commands.contact, run: contact },
  { name: 'resume', summary: t.commands.resume, run: resume },
  {
    name: 'open',
    args: '<app>',
    summary: t.commands.open,
    options: () => APP_IDS,
    run: open,
  },
  {
    name: 'theme',
    args: '<mode>',
    summary: t.commands.theme,
    options: () => THEME_PREFERENCES,
    run: theme,
  },
  {
    name: 'sound',
    args: '<on|off>',
    summary: t.commands.sound,
    options: () => SOUND_STATES,
    run: sound,
  },
  {
    name: 'ls',
    args: '[topic]',
    summary: t.commands.ls,
    options: () => TOPICS,
    run: (args, ctx) => {
      const topic = args[0];
      if (!topic) {
        return say(text(span(TOPICS.join('  '), 'accent')), hint(t.ls.hint));
      }
      const command = (TOPICS as readonly string[]).includes(topic.toLowerCase())
        ? find(topic)
        : undefined;
      return command ? command.run([], ctx) : say(error(t.ls.unknown(topic)));
    },
  },
  { name: 'history', summary: t.commands.history, run: history },
  {
    name: 'echo',
    args: '<text>',
    summary: t.commands.echo,
    run: (args) => say(text(span(args.join(' ')))),
  },
  {
    name: 'date',
    summary: t.commands.date,
    run: (_args, ctx) => say(text(span(formatClock(ctx.now)))),
  },
  {
    name: 'clear',
    summary: t.commands.clear,
    run: () => ({ lines: [], effect: { type: 'clear' } }),
  },
  {
    name: 'exit',
    summary: t.commands.exit,
    run: () => ({ lines: [text(span(t.exit))], effect: { type: 'exit' } }),
  },
  // The easter eggs: not in `help`, not offered by completion.
  {
    name: 'coffee',
    run: () =>
      say(
        ...COFFEE_ART.map(
          (row): TextLine => ({ kind: 'text', spans: [span(row, 'heading')], art: 'line' }),
        ),
        blank(),
        text(...rich(t.coffee)),
      ),
  },
  { name: 'sudo', run: () => say(text(span(t.sudo))) },
];

function find(name: string): Command | undefined {
  const key = name.toLowerCase();
  return COMMANDS.find((command) => command.name === key || command.aliases?.includes(key));
}

/** Names of the commands `help` lists, in its order. */
export function visibleNames(): string[] {
  return COMMANDS.filter((command) => command.summary).map((command) => command.name);
}

/** Every name that runs a command, aliases and easter eggs included. */
export function allNames(): string[] {
  return COMMANDS.flatMap((command) => [command.name, ...(command.aliases ?? [])]);
}

function summaryOf(command: Command): Span[] {
  const summary = [span(command.summary ?? '')];
  const alias = command.aliases?.[0];
  return alias ? [...summary, span(' '), ...rich(t.help.alias(alias), 'muted')] : summary;
}

function help(): CommandResult {
  const visible = COMMANDS.filter((command) => command.summary);
  return say(
    text(span(t.help.title, 'heading')),
    ...rows(
      visible.map((command) => [
        [
          span(command.name, 'accent'),
          ...(command.args ? [span(` ${command.args}`, 'muted')] : []),
        ],
        summaryOf(command),
      ]),
      2,
    ),
    blank(),
    text(span(t.help.keys, 'muted')),
    text(span(t.help.secret, 'muted')),
  );
}

function helpFor(name: string): CommandResult {
  const command = find(name);
  if (!command?.summary) return say(error(t.help.unknown(name)));
  return say(text(span(t.usage(syntax(command)), 'accent')), text(...summaryOf(command)));
}

/** Runs one command line. An empty line prints nothing. */
export function run(input: string, ctx: CommandContext): CommandResult {
  const [name, ...args] = tokenize(input);
  if (name === undefined || name === '') return { lines: [] };
  const command = find(name);
  if (!command) return say(error(t.notFound(name)));
  return command.run(args, ctx);
}

// ---------------------------------------------------------------------------------------------
// Completion

export interface Completion {
  /** The completed line; the input itself when nothing completes. */
  readonly value: string;
  /** The candidates, when they share no longer prefix than what was typed; otherwise empty. */
  readonly options: readonly string[];
}

function commonPrefix(words: readonly string[]): string {
  let prefix = words[0] ?? '';
  for (const word of words) {
    while (!word.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  return prefix;
}

/**
 * Completes the last word of a line: a command name for the first word, the command's options
 * (app ids, project ids, theme modes...) for the second. One match completes and adds a space;
 * several extend to their common prefix, or come back as `options` when that adds nothing.
 */
export function complete(input: string): Completion {
  const word = /\S*$/.exec(input)?.[0] ?? '';
  const before = input.slice(0, input.length - word.length);
  const previous = tokenize(before);

  let candidates: readonly string[] = [];
  if (previous.length === 0) candidates = visibleNames();
  else if (previous.length === 1) candidates = find(previous[0] ?? '')?.options?.() ?? [];

  const typed = word.toLowerCase();
  const matches = candidates.filter((candidate) => candidate.startsWith(typed));
  if (matches.length === 0) return { value: input, options: [] };
  if (matches.length === 1) return { value: `${before}${matches[0]} `, options: [] };
  const prefix = commonPrefix(matches);
  if (prefix.length > typed.length) return { value: before + prefix, options: [] };
  return { value: input, options: matches };
}

// ---------------------------------------------------------------------------------------------
// Banner

/** The monogram at the top of the banner, in block characters. Rows are padded to one width. */
const MONOGRAM = [
  '██      ██  ██',
  '██      ██  ██',
  '██      ██████',
  '██      ██  ██',
  '██████  ██  ██',
];

/** What the terminal shows when it opens. */
export function welcome(): Line[] {
  return [
    ...MONOGRAM.map(
      (row): TextLine => ({ kind: 'text', spans: [span(row, 'accent')], art: 'solid' }),
    ),
    blank(),
    text(span(t.welcome.greeting, 'strong')),
    text(...rich(t.welcome.hint, 'muted')),
  ];
}
