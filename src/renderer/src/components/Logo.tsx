// Logo SpacePart: planeta com anel orbital. Mesmo desenho do ícone em build/icon.png.
export function Logo({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="sp-planet" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22e5ff" />
          <stop offset="1" stopColor="#a855f7" />
        </linearGradient>
        <linearGradient id="sp-ring" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff2bd6" />
          <stop offset="1" stopColor="#22e5ff" />
        </linearGradient>
      </defs>
      <g transform="rotate(-25 32 32)">
        <path d="M8 32a24 7.5 0 0 1 48 0" fill="none" stroke="url(#sp-ring)" strokeWidth="3" />
      </g>
      <circle cx="32" cy="32" r="14" fill="url(#sp-planet)" />
      <g transform="rotate(-25 32 32)">
        <path d="M56 32a24 7.5 0 0 1-48 0" fill="none" stroke="url(#sp-ring)" strokeWidth="3" />
        <circle cx="8" cy="32" r="3.2" fill="#ff2bd6" />
        <circle cx="56" cy="32" r="3.2" fill="#22e5ff" />
      </g>
    </svg>
  )
}
