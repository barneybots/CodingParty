// Ícones de traço (24×24), desenhados para o CodingParty. Herdam a cor do texto.

const PATHS = {
  home: <path d="M4 11l8-7 8 7M6 9.5V20h4.5v-5.5h3V20H18V9.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  note: (
    <>
      <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
      <path d="M9 8.5h6M9 12h6M9 15.5h3.5" />
    </>
  ),
  group: (
    <>
      <rect x="3" y="5" width="18" height="15" rx="3" strokeDasharray="3 2.5" />
      <path d="M6.5 5V3.5h6" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <ellipse cx="12" cy="12" rx="3.8" ry="8.5" />
      <path d="M3.5 12h17" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8.5" r="3" />
      <circle cx="17" cy="9.5" r="2.4" />
      <path d="M3.5 19.5c0-3.2 2.5-5.5 5.5-5.5s5.5 2.3 5.5 5.5M15.5 14.3c2.6.1 4.5 2.1 4.5 5" />
    </>
  ),
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </>
  ),
  activity: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  pencil: <path d="M4 20l1-4.5L16 4.5 19.5 8 8.5 19zM14 6.5L17.5 10" />,
  cursor: <path d="M6 3.5l12 7-5.5 1.5L10 17.5z" />,
  rect: <rect x="4" y="6" width="16" height="12" rx="2.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="8.5" ry="6" />,
  arrow: <path d="M5 19L18.5 5.5M10 5h9v9" />,
  text: <path d="M5 6.5V4.5h14v2M12 4.5v15M9 19.5h6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  alert: <path d="M12 4l9 15.5H3zM12 10v4.5M12 17v.01" />,
  undo: <path d="M9 14L4.5 9.5 9 5M5 9.5h9.5a5 5 0 0 1 0 10H11" />,
  history: <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4.5v4h4M12 8v4.5l3 2" />,
  chevronLeft: <path d="M14.5 6l-6 6 6 6" />,
  sparkles: (
    <path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7-4.7-1.8 4.7-1.8zM18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </>
  ),
  expand: <path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5" />,
  shrink: <path d="M20 10h-6V4M4 14h6v6M14 10l6.5-6.5M10 14l-6.5 6.5" />,
  focus: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <path d="M7.5 10l3 2.5-3 2.5M12.5 15.5h4" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  restart: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.2h-4.2" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
    </>
  ),
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>
  ),
  board: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16M15 4v16M5.5 8h1.5M11 8h2M11 11h2M17 8h1.5" />
    </>
  ),
  flow: (
    <>
      <circle cx="5.5" cy="12" r="2.2" />
      <circle cx="18.5" cy="6.5" r="2.2" />
      <circle cx="18.5" cy="17.5" r="2.2" />
      <path d="M7.6 11.2l8.7-3.8M7.6 12.8l8.7 3.8" />
    </>
  ),
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  arrowDown: <path d="M12 5v14M6 13l6 6 6-6" />,
  save: <path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6" />,
  gauge: (
    <>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="M12 17l4-5" />
      <circle cx="12" cy="17" r="1.2" fill="currentColor" />
    </>
  ),
  brain: (
    <>
      <path d="M9.5 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5.2 3 3 0 0 0 2 4.8 3 3 0 0 0 5.5 1.5V6a2.5 2.5 0 0 0-2.5-1.5z" />
      <path d="M14.5 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5.2 3 3 0 0 1-2 4.8 3 3 0 0 1-5.5 1.5" />
    </>
  ),
  shield: <path d="M12 3.5l7 2.5v5.5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" />,
  chat: <path d="M4.5 5.5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4 3.5V16.5H4.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM8 10h8M8 13h5" />,
  terminal: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M7 9.5l3 2.5-3 2.5M12.5 15h4.5" />
    </>
  ),
  file: <path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20zM14 3.5V8h4" />,
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M5 17.5l4.5-4.5 3 3 2.5-2.5 4 4" />
    </>
  ),
  share: (
    <>
      <circle cx="6" cy="12" r="2.4" />
      <circle cx="18" cy="6" r="2.4" />
      <circle cx="18" cy="18" r="2.4" />
      <path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8" />
    </>
  ),
  // Símbolos dos tipos de agente
  'agent-claude': <path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6L6 18" />,
  'agent-opencode': (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" />
    </>
  ),
  'agent-freebuff': <path d="M13.5 2.5L5 13.5h6.2L10 21.5l9-11.5h-6.3z" />,
  'agent-codex': (
    <>
      <path d="M12 3l9 9-9 9-9-9z" />
      <path d="M12 8.5l3.5 3.5-3.5 3.5-3.5-3.5z" />
    </>
  ),
  'agent-zcode': <path d="M6 6h12L6 18h12" />,
  'agent-kilo': <path d="M7 4v16M7 12l9-8M7 12l9 8" />,
  'agent-qwen': (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M15.5 15.5L20 20" />
    </>
  ),
  'agent-kimi': <path d="M15 4a8 8 0 1 0 5 13A7 7 0 0 1 15 4z" />,
  'agent-pi': <path d="M5 7h14M9 7v12M15 7v9c0 2 1 3 3 3" />,
  'agent-grok': (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M7 17L17 7" />
    </>
  ),
  'agent-agy': <path d="M12 4l8 15H4z" />,
  'agent-shell': <path d="M5 7l5 5-5 5M12.5 17.5h6.5" />,
  // Modo Mesa e os arranjos dela
  mesa: (
    <>
      <rect x="3.5" y="4.5" width="7.5" height="15" rx="1.8" />
      <rect x="13" y="4.5" width="7.5" height="6.5" rx="1.8" />
      <rect x="13" y="13" width="7.5" height="6.5" rx="1.8" />
    </>
  ),
  map: <path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13" />,
  'layout-auto': (
    <>
      <rect x="3.5" y="4.5" width="7.5" height="6.5" rx="1.5" />
      <rect x="13" y="4.5" width="7.5" height="6.5" rx="1.5" />
      <rect x="3.5" y="13" width="7.5" height="6.5" rx="1.5" />
      <rect x="13" y="13" width="7.5" height="6.5" rx="1.5" />
    </>
  ),
  'layout-colunas': (
    <>
      <rect x="3" y="4.5" width="5" height="15" rx="1.5" />
      <rect x="9.5" y="4.5" width="5" height="15" rx="1.5" />
      <rect x="16" y="4.5" width="5" height="15" rx="1.5" />
    </>
  ),
  'layout-linhas': (
    <>
      <rect x="3.5" y="3.5" width="17" height="4.6" rx="1.5" />
      <rect x="3.5" y="9.7" width="17" height="4.6" rx="1.5" />
      <rect x="3.5" y="15.9" width="17" height="4.6" rx="1.5" />
    </>
  ),
  'layout-destaque': (
    <>
      <rect x="3.5" y="4.5" width="10.5" height="15" rx="1.5" />
      <rect x="15.5" y="4.5" width="5" height="6.5" rx="1.5" />
      <rect x="15.5" y="13" width="5" height="6.5" rx="1.5" />
    </>
  ),
  sidebar: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M15 4.5v15" />
    </>
  ),
  bell: <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />,
  chevronDown: <path d="M6 9.5l6 6 6-6" />,
  'align-top': (
    <>
      <path d="M4 4h16" />
      <rect x="6" y="7.5" width="4.5" height="12" rx="1.2" />
      <rect x="13.5" y="7.5" width="4.5" height="7" rx="1.2" />
    </>
  ),
  'align-left': (
    <>
      <path d="M4 4v16" />
      <rect x="7.5" y="6" width="12" height="4.5" rx="1.2" />
      <rect x="7.5" y="13.5" width="7" height="4.5" rx="1.2" />
    </>
  ),
  layers: <path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8zM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />,
  power: <path d="M12 3.5v8M7.2 6.3a7.5 7.5 0 1 0 9.6 0" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5.2l3.2 2" />
    </>
  ),
  land: <path d="M12 3.5v11M7 10l5 5 5-5M4 20h16" />,
  tree: (
    <>
      <path d="M6 4v14.5h5M6 9.5h5" />
      <rect x="11" y="6.5" width="9" height="6" rx="1.5" />
      <rect x="11" y="15.5" width="9" height="6" rx="1.5" />
    </>
  ),
  play: <path d="M7.5 5l11 7-11 7z" />,
  pause: <path d="M8.5 5v14M15.5 5v14" />,
  chevronRight: <path d="M9.5 6l6 6-6 6" />,
  tidy: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 1.8-1 1.3-2.1-.6-1.2.2-2.4 1.6-2.4h1.6a4 4 0 0 0 4-4c0-4.7-3.8-8.5-8.5-8.5z" />
      <circle cx="7.5" cy="11" r="1.1" fill="currentColor" />
      <circle cx="10.5" cy="7.2" r="1.1" fill="currentColor" />
      <circle cx="15" cy="7.8" r="1.1" fill="currentColor" />
    </>
  ),
  trash: <path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  grip: (
    <>
      <circle cx="9" cy="7" r="1.1" fill="currentColor" />
      <circle cx="15" cy="7" r="1.1" fill="currentColor" />
      <circle cx="9" cy="12" r="1.1" fill="currentColor" />
      <circle cx="15" cy="12" r="1.1" fill="currentColor" />
      <circle cx="9" cy="17" r="1.1" fill="currentColor" />
      <circle cx="15" cy="17" r="1.1" fill="currentColor" />
    </>
  )
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }): React.JSX.Element {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  )
}
