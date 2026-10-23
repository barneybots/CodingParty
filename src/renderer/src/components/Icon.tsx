// Ícones de traço (24×24), desenhados para o SpacePart. Herdam a cor do texto.

const PATHS = {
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
  chevronLeft: <path d="M14.5 6l-6 6 6 6" />,
  sparkles: (
    <path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7-4.7-1.8 4.7-1.8zM18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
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
