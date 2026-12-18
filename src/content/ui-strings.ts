import type { AppId } from '../app/apps';

/**
 * Every label the HUD, the desktop and the static pages show, in one place. The site is English
 * only, so these are plain strings (no i18n). Keep them short: most sit in buttons and menus.
 */
export const ui = {
  hud: {
    openComputer: 'Open computer',
    /** Accessible name of the progress bar while the room loads. */
    loading: 'Loading the room',
    /** What the loader shows under the bar at each stage of loading. */
    loadingStages: {
      engine: 'Waking up the room',
      assets: 'Moving the furniture in',
      compile: 'Turning on the lights',
    },
    loaded: 'The room is ready',
    roomUnavailable: 'The 3D room cannot run on this device, but the computer still works.',
    /** Link shown when JavaScript is off. */
    resumeLink: 'Read the resume',
  },
  desktop: {
    /** The always-visible button in the top bar that returns to the room. */
    exit: 'Exit',
    /** The same action as an item in the system menu. */
    exitToRoom: 'Exit to room',
    systemMenu: 'Site menu',
    aboutThisSite: 'About this site',
    dock: 'Apps',
    clock: 'Current time',
    closeWindow: 'Close',
    minimizeWindow: 'Minimize',
    maximizeWindow: 'Maximize',
    restoreWindow: 'Restore',
    /** Landmark around the dock; `dock` names the toolbar of app buttons inside it. */
    dockLandmark: 'Dock',
    /** Read after an app's name in the dock when its window is open: "About, open". */
    appOpen: 'open',
    menuBar: 'Menu bar',
    /** What the menu bar shows in place of an app name when no window is focused. */
    desktopName: 'Desktop',
    desktopIcons: 'Desktop shortcuts',
    windowMenu: 'Window',
    helpMenu: 'Help',
    /** Followed by the app name: "Hide About". */
    hideApp: 'Hide',
    hideOthers: 'Hide others',
    showAll: 'Show all windows',
    openWindows: 'Open windows',
    noWindows: 'No open windows',
    showWelcome: 'Show the welcome note',
    viewResume: 'View the resume',
    getInTouch: 'Get in touch',
    loadingApp: 'Opening…',
    appFailed: 'This app could not open.',
    retry: 'Try again',
    /** The sticky note on the desktop. */
    welcome: {
      label: 'Welcome note',
      title: 'Hi, welcome to my desktop!',
      body: [
        'Open an app from the dock at the bottom, or double-click an icon on the right.',
        'When you are done, press Exit at the top right to go back to the room.',
      ],
      sign: '— Leonardo',
      dismiss: 'Dismiss the note',
    },
    /** The panel that "About this site" opens from the site menu. */
    aboutSite: {
      title: 'About this site',
      lead: "Leonardo Horiba's personal site.",
      body: [
        'A small low-poly room you can look around, with a computer that opens onto this desktop, where the work lives.',
        'Built with three.js and Preact, bundled with Vite. Furniture from the Kenney Furniture Kit (CC0); fonts Inter and Nunito (OFL); icons from Lucide (ISC).',
        'No cookies and no tracking. Your theme and sound settings stay in this browser.',
      ],
      close: 'Close',
    },
  },
  apps: {
    about: 'About',
    experience: 'Experience',
    projects: 'Projects',
    skills: 'Skills',
    resume: 'Resume',
    contact: 'Contact',
    terminal: 'Terminal',
  } satisfies Record<AppId, string>,
  /** Labels shared by the desktop's content apps. */
  appCommon: {
    /** Read by screen readers after a link that opens in a new tab. */
    newTab: '(opens in a new tab)',
  },
  aboutApp: {
    /** Read before the location. */
    location: 'Location',
    links: 'Links',
    story: 'My story',
    languages: 'Languages',
    explore: 'Keep exploring',
    /** A line under each app the About window links to. */
    exploreHints: {
      experience: 'Roles and results',
      projects: 'What I built',
      resume: 'Printable resume',
    },
  },
  experienceApp: {
    experienceTab: 'Experience',
    educationTab: 'Education',
    languages: 'Languages',
    /** Accessible name of the tab list. */
    tabs: 'Experience and education',
    /** Accessible name of the list of companies. */
    companies: 'Companies',
    stack: 'Stack',
    /** Returns from a company to the list, in the compact layout. */
    back: 'Back',
  },
  projectsApp: {
    featured: 'Featured',
    more: 'More projects',
    impact: 'Impact',
    stack: 'Stack',
    lead: 'What I built, and what it changed.',
    back: 'Back to projects',
    /** Read after the number of stack items a card leaves out: "3 more". */
    moreStack: 'more',
    role: 'Role',
    period: 'Period',
    links: 'Links',
  },
  skillsApp: {
    lead: 'The tools and techniques I work with, grouped as on my resume.',
  },
  resume: {
    openPdf: 'Open PDF',
    pageTitle: 'Resume',
    summary: 'Summary',
    experience: 'Experience',
    skills: 'Skills',
    education: 'Education',
    languages: 'Languages',
    stack: 'Stack',
    backToSite: 'Back to the room',
    contact: 'Contact',
    /** The Resume app's link to the static /resume/ page. */
    printable: 'Printable page',
  },
  contact: {
    email: 'Email',
    linkedin: 'LinkedIn',
    github: 'GitHub',
    copyEmail: 'Copy email',
    copied: 'Copied',
    title: 'Get in touch',
    lead: 'Write to me, or find me on LinkedIn and GitHub.',
    sendEmail: 'Send an email',
    copiedStatus: 'Email address copied.',
    copyFailed: 'Could not copy it here. The address is selected, ready to copy.',
    /** Heading over the LinkedIn and GitHub links. */
    elsewhere: 'Elsewhere',
  },
  theme: {
    label: 'Theme',
    light: 'Light',
    dark: 'Dark',
    auto: 'Auto',
    autoHint: 'Follow the system setting',
    toLight: 'Switch to light theme',
    toDark: 'Switch to dark theme',
  },
  sound: {
    label: 'Sound',
    mute: 'Mute sound',
    unmute: 'Turn sound on',
  },
  music: {
    label: 'Music',
    play: 'Play',
    pause: 'Pause',
    /** The player that the radio in the room opens (behind `features.music`). */
    player: 'Music player',
    close: 'Close the music player',
    seek: 'Position in the track',
    volume: 'Volume',
    /** The seek bar's spoken value: "1:05 of 3:20". */
    timeOf: (current: string, total: string) => `${current} of ${total}`,
    /** Shown in place of a duration before the track has loaded. */
    unknownTime: '–:––',
    source: 'Source',
    failed: 'The track could not play.',
    noTrack: 'No track yet',
  },
  /**
   * The Terminal app. Text between single quotes (`'help'`) is shown as a command the visitor
   * can type. The functions build messages that name what the visitor typed.
   */
  terminal: {
    /** The prompt before every command, `leonardo@room ~ %`, in parts so each gets a color. */
    prompt: { user: 'leonardo', host: 'room', path: '~', symbol: '%' },
    /** Accessible name of the command input. */
    inputLabel: 'Command',
    /** Read after the input's name. */
    inputHint:
      'Enter runs it. Tab completes, Up and Down browse the history, Esc clears the line or, when it is empty, leaves the terminal.',
    /** Accessible name of the output region. */
    outputLabel: 'Terminal output',
    /** Read before each command echoed in the output. */
    ranCommand: 'Command:',
    welcome: {
      greeting: "Hi, I'm Leonardo. Welcome to my terminal.",
      hint: "Type 'help' to see the commands, or start with 'whoami'.",
    },
    help: {
      title: 'Commands',
      keys: 'Tab completes, Up and Down browse the history, Ctrl+L clears the screen and Ctrl+C cancels the line.',
      secret: 'Psst: a couple of commands are not on this list.',
      /** After a command's summary when it has a short alias: "Companies, roles and dates (or 'exp')". */
      alias: (alias: string) => `(or '${alias}')`,
      unknown: (name: string) => `help: no command named '${name}'.`,
    },
    /** One line per command in `help`. */
    commands: {
      help: 'List the commands',
      whoami: 'Name, role and location',
      about: 'A short summary',
      experience: 'Jobs, roles and dates',
      projects: 'Selected projects',
      project: 'One project in detail',
      skills: 'Skills and languages',
      education: 'Degrees and studies',
      contact: 'E-mail, LinkedIn, GitHub',
      resume: 'Open the resume',
      open: 'Open a desktop app',
      theme: 'Light, dark or auto',
      sound: 'Turn sound on or off',
      ls: 'List the topics',
      history: 'The commands you ran',
      echo: 'Print some text',
      date: 'The date and time',
      clear: 'Clear the screen',
      exit: 'Back to the room',
    },
    notFound: (name: string) => `command not found: ${name}. Type 'help'.`,
    usage: (syntax: string) => `usage: ${syntax}`,
    about: { more: "Type 'open about' for the longer story." },
    experience: { more: "Type 'open experience' for the highlights of each role." },
    projects: {
      more: (id: string) => `Type 'project <id>' for the details, like 'project ${id}'.`,
      missing: "Type 'projects' to see the ids.",
      unknown: (id: string) => `project: no project named '${id}'.`,
      links: 'Links',
    },
    skills: { languages: 'Spoken languages' },
    resume: {
      opening: 'Opening the resume in a new tab.',
      fallback: 'If nothing opened, here is the link:',
    },
    open: {
      opening: (title: string) => `Opening ${title}…`,
      self: 'You are already here.',
      unknown: (name: string) => `open: no app named '${name}'.`,
      apps: 'Apps:',
    },
    theme: {
      current: (theme: string, resolved: string) =>
        theme === 'auto' ? `Theme: auto (${resolved} right now).` : `Theme: ${theme}.`,
      set: (theme: string) => `Theme set to ${theme}.`,
      setAuto: 'Theme set to auto: it follows your system.',
      hint: "Try 'theme light', 'theme dark' or 'theme auto'.",
    },
    sound: {
      on: 'Sound is on.',
      off: 'Sound is off.',
      turnedOn: 'Sound on.',
      turnedOff: 'Sound off.',
      hint: (next: string) => `Try 'sound ${next}'.`,
    },
    ls: {
      hint: "Type a name to read it, like 'about'.",
      unknown: (name: string) => `ls: cannot access '${name}': no such topic.`,
    },
    history: { empty: 'No commands yet.' },
    exit: 'Heading back to the room. See you there!',
    coffee: "One fresh coffee, on the house. Now, where were we? Try 'projects'.",
    sudo: 'Permission denied: the only superuser in this room is the houseplant.',
  },
  dates: {
    present: 'Present',
  },
};
