// Logo SpacePart: planeta com anel orbital, nas cores do tema (planeta no texto, anel apagado,
// satélites no destaque). Mesma geometria do ícone em build/icon.png.
export function Logo({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <g transform="rotate(-25 32 32)">
        <path d="M8 32a24 7.5 0 0 1 48 0" fill="none" style={{ stroke: 'var(--text-dim)' }} strokeWidth="3" />
      </g>
      <circle cx="32" cy="32" r="14" style={{ fill: 'var(--text)' }} />
      <g transform="rotate(-25 32 32)">
        <path d="M56 32a24 7.5 0 0 1-48 0" fill="none" style={{ stroke: 'var(--text-muted)' }} strokeWidth="3" />
        <circle cx="8" cy="32" r="3.2" style={{ fill: 'var(--accent)' }} />
        <circle cx="56" cy="32" r="3.2" style={{ fill: 'var(--accent)' }} />
      </g>
    </svg>
  )
}
