import { describe, expect, it } from 'vitest';
import { findPhoneLike } from '../../scripts/lib/phone-guard.ts';
import { APP_IDS } from '../../src/app/apps.ts';
import {
  education,
  experience,
  formatPeriod,
  profile,
  projects,
  skills,
  ui,
} from '../../src/content/index.ts';
import {
  allNames,
  type CommandContext,
  complete,
  formatClock,
  type Line,
  lineText,
  type RowLine,
  rich,
  run,
  type Span,
  tokenize,
  visibleNames,
  welcome,
} from '../../src/os/apps/terminal/commands.ts';
import { CommandHistory } from '../../src/os/apps/terminal/history.ts';

const ctx = (overrides: Partial<CommandContext> = {}): CommandContext => ({
  history: [],
  now: new Date(2026, 10, 29, 22, 15, 3),
  theme: 'auto',
  resolvedTheme: 'dark',
  muted: false,
  ...overrides,
});

const out = (input: string, context = ctx()) => run(input, context);
const texts = (lines: readonly Line[]) => lines.map(lineText);
const allText = (lines: readonly Line[]) => texts(lines).join('\n');
const spansOf = (lines: readonly Line[]): Span[] =>
  lines.flatMap((line) => (line.kind === 'text' ? line.spans : [...line.key, ...line.value]));
const links = (lines: readonly Line[]) => spansOf(lines).filter((span) => span.href);
const rowsOf = (lines: readonly Line[]) => lines.filter((l): l is RowLine => l.kind === 'row');
const keyText = (row: RowLine) => row.key.map((span) => span.text).join('');

describe('tokenize', () => {
  it('splits on runs of spaces and tabs, ignoring the ends', () => {
    expect(tokenize('  echo   hello \t world  ')).toEqual(['echo', 'hello', 'world']);
    expect(tokenize('')).toEqual([]);
    expect(tokenize('   ')).toEqual([]);
  });

  it('keeps quoted text together, spaces included', () => {
    expect(tokenize('echo "hello   world"')).toEqual(['echo', 'hello   world']);
    expect(tokenize("echo 'single  quoted' x")).toEqual(['echo', 'single  quoted', 'x']);
    expect(tokenize('echo "it\'s"')).toEqual(['echo', "it's"]);
  });

  it('joins quoted parts to the text around them', () => {
    expect(tokenize('a"b c"d')).toEqual(['ab cd']);
    expect(tokenize(`x'y z'`)).toEqual(['xy z']);
  });

  it('keeps an empty quoted word', () => {
    expect(tokenize('echo "" x')).toEqual(['echo', '', 'x']);
  });

  it('handles escapes inside double quotes and outside quotes', () => {
    expect(tokenize('echo "say \\"hi\\""')).toEqual(['echo', 'say "hi"']);
    expect(tokenize('echo a\\ b')).toEqual(['echo', 'a b']);
    expect(tokenize("echo 'no \\escape'")).toEqual(['echo', 'no \\escape']);
  });

  it('runs an unclosed quote to the end of the line', () => {
    expect(tokenize('echo "unclosed   words')).toEqual(['echo', 'unclosed   words']);
  });
});

describe('rich', () => {
  it('marks quoted commands and keeps the text as is', () => {
    const spans = rich("Type 'help' or 'project <id>'.", 'muted');
    expect(spans.map((s) => s.text).join('')).toBe("Type 'help' or 'project <id>'.");
    expect(spans.filter((s) => s.tone === 'accent').map((s) => s.text)).toEqual([
      "'help'",
      "'project <id>'",
    ]);
  });

  it('leaves apostrophes inside words alone', () => {
    const spans = rich("I'm here, aren't I?");
    expect(spans.every((s) => s.tone !== 'accent')).toBe(true);
  });
});

describe('run', () => {
  it('prints nothing for an empty line', () => {
    expect(out('').lines).toEqual([]);
    expect(out('    ').lines).toEqual([]);
  });

  it('answers an unknown command with the not-found line', () => {
    const result = out('frobnicate --now');
    expect(texts(result.lines)).toEqual(["command not found: frobnicate. Type 'help'."]);
    expect(result.effect).toBeUndefined();
    const spans = spansOf(result.lines);
    expect(spans.find((s) => s.text === "'help'")?.tone).toBe('accent');
  });

  it('ignores the case of command names', () => {
    expect(allText(out('WhoAmI').lines)).toBe(allText(out('whoami').lines));
  });

  it('help lists every visible command once, and none of the easter eggs', () => {
    const rows = rowsOf(out('help').lines);
    const names = rows.map((row) => row.key[0]?.text);
    expect(names).toEqual(visibleNames());
    expect(new Set(names).size).toBe(names.length);
    for (const egg of ['coffee', 'sudo']) expect(names).not.toContain(egg);
    for (const row of rows)
      expect(
        row.value
          .map((s) => s.text)
          .join('')
          .trim(),
      ).not.toBe('');
    expect(allText(out('help').lines)).toContain(ui.terminal.help.secret);
  });

  it('help lists every command the brief asks for', () => {
    expect(visibleNames()).toEqual(
      expect.arrayContaining([
        'help',
        'whoami',
        'about',
        'experience',
        'projects',
        'project',
        'skills',
        'education',
        'contact',
        'resume',
        'open',
        'theme',
        'sound',
        'clear',
        'history',
        'exit',
        'echo',
        'date',
      ]),
    );
  });

  it('help <command> shows its usage, and rejects unknown names', () => {
    expect(texts(out('help project').lines)[0]).toBe('usage: project <id>');
    expect(texts(out('help nope').lines)).toEqual(["help: no command named 'nope'."]);
    expect(texts(out('help coffee').lines)).toEqual(["help: no command named 'coffee'."]);
  });

  it('whoami prints the name, headline and location', () => {
    expect(texts(out('whoami').lines)).toEqual([profile.name, profile.headline, profile.location]);
  });

  it('about prints the summary', () => {
    expect(texts(out('about').lines)[0]).toBe(profile.summary);
  });

  it('experience (and exp) prints every company, role and period', () => {
    const lines = out('experience').lines;
    expect(allText(out('exp').lines)).toBe(allText(lines));
    const text = allText(lines);
    for (const job of experience) {
      expect(text).toContain(job.company);
      for (const role of job.roles) {
        const row = rowsOf(lines).find(
          (r) =>
            keyText(r) === role.title && r.value[0]?.text === formatPeriod(role.start, role.end),
        );
        expect(row, `${job.company} ${role.title}`).toBeDefined();
      }
    }
    // One key column for every company, so the dates line up.
    expect(new Set(rowsOf(lines).map((r) => r.keyWidth)).size).toBe(1);
  });

  it('projects (and ls projects) lists every project id, featured first', () => {
    const lines = out('projects').lines;
    expect(allText(out('ls projects').lines)).toBe(allText(lines));
    expect(rowsOf(lines).map(keyText)).toEqual(projects.map((p) => p.id));
    expect(allText(lines)).toContain(ui.projectsApp.featured);
  });

  it('project <id> prints the details of each project', () => {
    for (const p of projects) {
      const lines = out(`project ${p.id}`).lines;
      const text = allText(lines);
      expect(texts(lines)[0]).toBe(p.title);
      expect(text).toContain(p.org);
      expect(text).toContain(p.summary);
      expect(text).toContain(p.impact);
      if (p.stack.length > 0) expect(text).toContain(p.stack.join(', '));
    }
    expect(allText(out(`project ${projects[0]?.id.toUpperCase()}`).lines)).toContain(
      projects[0]?.title,
    );
  });

  it('project without an id, or with an unknown one, explains itself', () => {
    expect(texts(out('project').lines)[0]).toBe('usage: project <id>');
    expect(texts(out('project nope').lines)[0]).toBe("project: no project named 'nope'.");
  });

  it('skills prints every group, every item and the spoken languages', () => {
    const text = allText(out('skills').lines);
    for (const group of skills) {
      expect(text).toContain(group.label);
      for (const item of group.items) expect(text).toContain(item);
    }
    for (const language of profile.languages) expect(text).toContain(language.name);
  });

  it('education prints every institution and period', () => {
    const text = allText(out('education').lines);
    for (const entry of education) {
      expect(text).toContain(entry.institution);
      expect(text).toContain(entry.field);
      expect(text).toContain(formatPeriod(entry.start, entry.end));
    }
  });

  it('contact links the e-mail, LinkedIn and GitHub', () => {
    const found = links(out('contact').lines);
    expect(found.map((s) => s.href)).toEqual([
      `mailto:${profile.email}`,
      profile.links.linkedin,
      profile.links.github,
    ]);
    expect(found[0]?.text).toBe(profile.email);
    expect(found[0]?.external).toBe(false);
    expect(found[1]?.external).toBe(true);
    expect(found[2]?.external).toBe(true);
  });

  it.each([
    [null, '/resume/'],
    ['https://example.com/cv.pdf', 'https://example.com/cv.pdf'],
  ])('resume with PDF URL %j opens and prints %s', (url, href) => {
    const previousUrl = profile.resumeUrl;
    profile.resumeUrl = url;
    try {
      const result = out('resume');
      expect(result.effect).toEqual({ type: 'open-url', href });
      expect(texts(result.lines)[0]).toBe(ui.terminal.resume.opening);
      expect(links(result.lines).map((s) => s.href)).toEqual([href]);
    } finally {
      profile.resumeUrl = previousUrl;
    }
  });

  it('open <app> opens the app, by id or title', () => {
    expect(out('open projects').effect).toEqual({ type: 'open-app', appId: 'projects' });
    expect(out('open Contact').effect).toEqual({ type: 'open-app', appId: 'contact' });
    expect(texts(out('open skills').lines)).toEqual(['Opening Skills…']);
  });

  it('open explains a missing or unknown app and lists the apps', () => {
    for (const input of ['open', 'open nope']) {
      const result = out(input);
      expect(result.effect).toBeUndefined();
      expect(allText(result.lines)).toContain(APP_IDS.join('  '));
    }
    expect(texts(out('open').lines)[0]).toBe('usage: open <app>');
    expect(texts(out('open nope').lines)[0]).toBe("open: no app named 'nope'.");
  });

  it('open terminal stays here', () => {
    const result = out('open terminal');
    expect(result.effect).toBeUndefined();
    expect(texts(result.lines)).toEqual([ui.terminal.open.self]);
  });

  it('theme switches the theme and reports it', () => {
    expect(out('theme dark').effect).toEqual({ type: 'theme', theme: 'dark' });
    expect(out('theme LIGHT').effect).toEqual({ type: 'theme', theme: 'light' });
    expect(out('theme auto').effect).toEqual({ type: 'theme', theme: 'auto' });
    expect(texts(out('theme').lines)[0]).toBe('Theme: auto (dark right now).');
    expect(texts(out('theme', ctx({ theme: 'light' })).lines)[0]).toBe('Theme: light.');
    const bad = out('theme blue');
    expect(bad.effect).toBeUndefined();
    expect(texts(bad.lines)).toEqual(['usage: theme light|dark|auto']);
  });

  it('sound turns sound on and off and reports it', () => {
    expect(out('sound off').effect).toEqual({ type: 'sound', muted: true });
    expect(out('sound on').effect).toEqual({ type: 'sound', muted: false });
    expect(texts(out('sound', ctx({ muted: true })).lines)[0]).toBe(ui.terminal.sound.off);
    expect(texts(out('sound', ctx({ muted: false })).lines)[0]).toBe(ui.terminal.sound.on);
    expect(texts(out('sound loud').lines)).toEqual(['usage: sound on|off']);
  });

  it('clear asks to clear the screen and prints nothing', () => {
    expect(out('clear')).toEqual({ lines: [], effect: { type: 'clear' } });
  });

  it('history numbers the commands run', () => {
    const lines = out('history', ctx({ history: ['whoami', 'help', 'history'] })).lines;
    expect(texts(lines)).toEqual(['  1  whoami', '  2  help', '  3  history']);
    expect(texts(out('history').lines)).toEqual([ui.terminal.history.empty]);
  });

  it('echo prints its arguments, quoted spaces kept', () => {
    expect(texts(out('echo   hello    "big   world"').lines)).toEqual(['hello big   world']);
    expect(texts(out('echo').lines)).toEqual(['']);
  });

  it('date prints the date and time', () => {
    expect(texts(out('date').lines)).toEqual(['Sun Nov 29 22:15:03 2026']);
    expect(formatClock(new Date(2027, 0, 4, 7, 5, 9))).toBe('Mon Jan 04 07:05:09 2027');
  });

  it('exit says goodbye and leaves the desktop', () => {
    const result = out('exit');
    expect(result.effect).toEqual({ type: 'exit' });
    expect(texts(result.lines)).toEqual([ui.terminal.exit]);
  });

  it('ls lists the topics and opens one', () => {
    expect(texts(out('ls').lines)[0]).toBe(
      'about  experience  projects  skills  education  contact',
    );
    expect(allText(out('ls skills').lines)).toBe(allText(out('skills').lines));
    expect(texts(out('ls nope').lines)).toEqual(["ls: cannot access 'nope': no such topic."]);
  });

  it('has a couple of friendly easter eggs', () => {
    const coffee = out('coffee').lines;
    expect(coffee.some((line) => line.kind === 'text' && line.art)).toBe(true);
    expect(allText(coffee)).toContain(ui.terminal.coffee);
    expect(texts(out('sudo make me a sandwich').lines)).toEqual([ui.terminal.sudo]);
  });

  it('no command prints anything that looks like a phone number', () => {
    const inputs = [
      ...allNames(),
      ...projects.map((p) => `project ${p.id}`),
      ...APP_IDS.map((id) => `open ${id}`),
      ...visibleNames().map((name) => `help ${name}`),
      'theme light',
      'sound off',
      'ls projects',
      'project nope',
    ];
    const context = ctx({ history: inputs });
    const printed = [allText(welcome())];
    for (const input of inputs) {
      const result = run(input, context);
      printed.push(allText(result.lines));
      for (const span of links(result.lines)) printed.push(span.href ?? '');
    }
    const everything = printed.join('\n');
    expect(everything).toContain(profile.email);
    expect(findPhoneLike(everything)).toEqual([]);
    expect(everything).not.toMatch(/\btel:/i);
  });
});

describe('welcome', () => {
  it('greets and suggests help', () => {
    const lines = welcome();
    const text = allText(lines);
    expect(text).toContain(ui.terminal.welcome.greeting);
    expect(spansOf(lines).some((s) => s.text === "'help'" && s.tone === 'accent')).toBe(true);
  });
});

describe('complete', () => {
  it('lists every visible command on an empty line', () => {
    expect(complete('')).toEqual({ value: '', options: visibleNames() });
  });

  it('completes a unique command name and adds a space', () => {
    expect(complete('he')).toEqual({ value: 'help ', options: [] });
    expect(complete('  who')).toEqual({ value: '  whoami ', options: [] });
    expect(complete('HE')).toEqual({ value: 'help ', options: [] });
  });

  it('extends to the common prefix, then lists the candidates', () => {
    expect(complete('pro')).toEqual({ value: 'project', options: [] });
    expect(complete('project')).toEqual({ value: 'project', options: ['projects', 'project'] });
    expect(complete('ex')).toEqual({ value: 'ex', options: ['experience', 'exit'] });
  });

  it('completes app ids after open', () => {
    expect(complete('open pr')).toEqual({ value: 'open projects ', options: [] });
    expect(complete('open ')).toEqual({ value: 'open ', options: [...APP_IDS] });
  });

  it('completes project ids, theme modes and sound states', () => {
    expect(complete('project llm')).toEqual({ value: 'project llm-', options: [] });
    expect(complete('project voice')).toEqual({ value: 'project voice-agent ', options: [] });
    expect(complete('theme d')).toEqual({ value: 'theme dark ', options: [] });
    expect(complete('sound o')).toEqual({ value: 'sound o', options: ['on', 'off'] });
    expect(complete('ls pro')).toEqual({ value: 'ls projects ', options: [] });
  });

  it('leaves the line alone when nothing matches', () => {
    expect(complete('cof')).toEqual({ value: 'cof', options: [] });
    expect(complete('nope x')).toEqual({ value: 'nope x', options: [] });
    expect(complete('open about ex')).toEqual({ value: 'open about ex', options: [] });
    expect(complete('whoami x')).toEqual({ value: 'whoami x', options: [] });
  });
});

describe('CommandHistory', () => {
  it('walks back and forward, and restores the line being typed', () => {
    const history = new CommandHistory();
    history.push('whoami');
    history.push('help');
    expect(history.back('ec')).toBe('help');
    expect(history.back('help')).toBe('whoami');
    expect(history.back('whoami')).toBeNull();
    expect(history.forward()).toBe('help');
    expect(history.forward()).toBe('ec');
    expect(history.forward()).toBeNull();
  });

  it('skips blank lines and an immediate repeat, and trims', () => {
    const history = new CommandHistory();
    history.push('  help  ');
    history.push('help');
    history.push('   ');
    history.push('about');
    history.push('help');
    expect(history.entries).toEqual(['help', 'about', 'help']);
  });

  it('starts over from the newest after a push or a reset', () => {
    const history = new CommandHistory();
    history.push('a');
    history.push('b');
    history.back('');
    history.back('');
    history.push('c');
    expect(history.back('')).toBe('c');
    history.reset();
    expect(history.back('x')).toBe('c');
  });

  it('forgets the oldest commands past its limit', () => {
    const history = new CommandHistory(3);
    for (const command of ['a', 'b', 'c', 'd']) history.push(command);
    expect(history.entries).toEqual(['b', 'c', 'd']);
  });

  it('does nothing with no history', () => {
    const history = new CommandHistory();
    expect(history.back('typed')).toBeNull();
    expect(history.forward()).toBeNull();
  });
});
