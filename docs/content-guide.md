# Content guide

Everything the site says about Leonardo lives in `src/content/`, as typed data that is separate
from the UI. The desktop apps (About, Experience, Projects, Skills, Resume, Contact and the
Terminal) and the static `/resume/` page all read it, so a change here shows up everywhere after
the next build.

## Ground rules

- **The CV is the only source.** Facts, dates, names and metrics come from the CV.
  Employer metrics are published exactly as the CV states them ("from 100% to 5%", "more than
  5x", "more than 100 TB").
- **`TODO(content)` marks a gap, never a guess.** When something would help but is not in the CV
  (a photo, a project link, a stack the CV does not name), leave it empty or null and add a
  `// TODO(content): ...` comment that says what is missing. Search for the open ones with
  `grep -rn "TODO(content)" src`. Replace a TODO only with a fact Leonardo confirms, then delete the
  comment.
- **E-mail yes, phone never.** Pages show the e-mail address and never a phone number, in any
  format. `tests/unit/content.test.ts` scans every content value and every file in `src/content/`
  with a generic phone pattern, and the build refuses to write a page that matches it.
- **English only.** No i18n: every string is plain English.
- **https only.** Every URL is a full `https://` URL.

After any edit, run `pnpm check` (types, lint, the content tests) and `pnpm build`, then open
`/resume/` with `pnpm preview`.

## Files

| File            | What it holds                                                                               |
| --------------- | ------------------------------------------------------------------------------------------- |
| `types.ts`      | The shapes of everything below. Read the comments on each field.                            |
| `profile.ts`    | Name, headline, location, summary, story, e-mail, links, languages, avatar and `resumeUrl`. |
| `experience.ts` | Companies and roles, newest first.                                                          |
| `education.ts`  | Schools, in the CV's order.                                                                 |
| `projects.ts`   | Projects derived from the CV's experience bullets.                                          |
| `skills.ts`     | Skill groups, in the CV's order.                                                            |
| `ui-strings.ts` | Every label the HUD, the desktop and the static pages show (buttons, menus, app names).     |
| `music.ts`      | The radio's music track, null until a CC0 track is chosen.                                  |
| `format.ts`     | Date and URL formatting shared by the UI and `/resume/` (`Jun 2025 – Present`).             |
| `index.ts`      | The barrel the rest of the code imports from (`music.ts` is imported directly).             |

### `profile.ts`

- `summary` is one paragraph and `story` is a list of paragraphs, both in a warm first-person
  voice. Keep every sentence traceable to the CV. The About app shows the story; `/resume/` shows
  the summary.
- `links.linkedin` and `links.github` are full profile URLs (the GitHub URL must include the
  username; a test checks it).
- `languages` holds the spoken languages, with a BCP 47 `code` that the structured data uses.
- `avatar` is null, so the UI shows the initials. Set it to an image path once there is a photo.
- Set `resumeUrl` once the updated PDF is available at a public HTTPS URL. While `resumeUrl` is
  null, the Resume app and `/resume/` omit the PDF link and the terminal opens the printable page.

### `experience.ts`

- One entry per company, newest first, with a stable kebab-case `id`. Projects reference that id,
  so rename it only together with them.
- `roles` are newest first. Dates are `YYYY-MM`; `end: null` means current, and only a company's
  newest role can be current.
- `highlights` are the CV's bullets. `stack` lists the technologies the CV names for the role.
- Write metrics as the CV does. The Experience and Projects apps set the figures in bold by
  themselves ("from 100% to 5%", "more than 5x", "more than 100 TB", "300+"; see `withMetrics`
  in `src/os/apps/common.tsx`), so the text needs no markup.

### `education.ts`

Dates are `YYYY` when the CV gives only years and `YYYY-MM` when it gives months. `shortName` is
the common abbreviation (`IME`) or null; `note` is extra detail from the CV or null.

### `projects.ts`

- Each project has a unique kebab-case `id`, an `experienceId` that points at `experience.ts`, and
  a `period` that must equal the dates of one of that company's roles: the CV does not date
  projects, so the role's window is the honest one. A test enforces it.
- `summary` says what it is, in the first person; `impact` is the outcome, with the CV's metric
  when there is one. The figures show in bold, as in the Experience app.
- `featured` is true exactly for the projects at the current employer, and featured projects come
  first. A test enforces both, so changing jobs means updating the flags.
- `links` is omitted until a public link exists (repository, write-up, talk or demo). Never invent
  one.

### `skills.ts`

Groups and items follow the CV. Group `id`s are unique kebab-case.

### `ui-strings.ts`

All interface text, in groups:

| Group                                                   | Where it shows                                                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `hud`                                                   | The room view: "Open computer", the loader, the no-WebGL note                                        |
| `desktop`                                               | The desktop shell: "Exit", "Exit to room", menus, dock, windows, the welcome note, "About this site" |
| `apps`                                                  | App names, one per app id                                                                            |
| `appCommon`                                             | Labels every content app shares (the "opens in a new tab" hint)                                      |
| `aboutApp`, `experienceApp`, `projectsApp`, `skillsApp` | One app each                                                                                         |
| `resume`                                                | The Resume app and the static `/resume/` page ("Open PDF", section titles)                           |
| `contact`                                               | The Contact app and the profile links                                                                |
| `theme`, `sound`                                        | The theme and sound controls                                                                         |
| `music`                                                 | The music player that the radio opens                                                                |
| `terminal`                                              | The Terminal app: prompt, help, every command's output                                               |
| `dates`                                                 | "Present" in date ranges                                                                             |

`ui.apps` must name every app id in `src/app/apps.ts`; the type system and a test both check it.
A test also pins the labels the design depends on: "Open computer", "Exit", "Exit to room" and
"Open PDF".

In `terminal` strings, text between single quotes (`'help'`) is a command the visitor can type:
the Terminal shows it in the accent color, quotes included. A quote opens after a space or a
parenthesis, so apostrophes inside words (`I'm`) are left alone; quote nothing but commands. Some
entries are functions that build a message around what the visitor typed.

### `music.ts`

`musicTrack` is null, so the radio is plain furniture. To turn music on, follow the steps at the
top of the file:

1. pick a CC0 track (no copyrighted music, no attribution required);
2. put the file in `public/music/` (or use a stable absolute URL) and list it in `CREDITS.md`;
3. fill in `musicTrack`: `src`, `title`, `artist`, `license` and `sourceUrl`;
4. set `music: true` in `src/app/features.ts`.

The radio opens the player only when both the flag and the track are set. To try the player
before that, open the dev server with `?music`: it plays a generated test tone, and the
production build leaves that code out.

## Adding something

- **A new role at the same company**: add it at the top of that company's `roles`, and give the
  previous role an `end`.
- **A new company**: add it at the top of `experience`, then flip `featured` on the projects.
- **A new project**: add it to `projects`, featured ones first, with its company's `experienceId`
  and a role's dates as `period`.
- **A new label**: add it to its group in `ui-strings.ts` and read it from there; never hard-code
  UI text in components.
