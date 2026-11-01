// Logo SpacePart: o espaço repartido em painéis, um agente em cada um. Nas cores do tema
// (painel em destaque no texto com o prompt, painel claro apagado, ponto de estado no destaque).
// Mesma geometria do ícone em build/icon.png (scripts/make-icon.mjs).
export function Logo({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="9" y="11" width="22" height="42" rx="4.5" style={{ fill: 'var(--text)' }} />
      <path d="M15 26l6 6-6 6M23.5 39H27" fill="none" style={{ stroke: 'var(--bg-elevated)' }} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="35" y="11" width="20" height="18" rx="4.5" style={{ fill: 'var(--text-muted)' }} />
      <rect x="36.2" y="34.2" width="17.6" height="17.6" rx="3.3" fill="none" style={{ stroke: 'var(--text-dim)' }} strokeWidth="2.4" />
      <circle cx="45" cy="43" r="3.6" style={{ fill: 'var(--accent)' }} />
    </svg>
  )
}
