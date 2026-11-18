import { useId } from 'react'

// Logo CodingParty: um computador sorridente de chapéu de festa, em tons de cinza (cores --logo-*
// do tema: claro no escuro, escuro no Claro). Mesma geometria do ícone em build/icon.png
// (scripts/make-icon.mjs), sem o fundo: fica sobre a barra ou o canvas.
export function Logo({ className, confetti = false }: { className?: string; confetti?: boolean }): React.JSX.Element {
  const hatClip = `logo-hat-${useId().replace(/:/g, '')}`
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <clipPath id={hatClip}>
          <path d="M43 3.5L31.5 25.5L50.5 22.8z" />
        </clipPath>
      </defs>
      {confetti && (
        <g className="logo__confetti">
          <circle cx="8" cy="14" r="1.9" fill="var(--logo-dot)" />
          <circle cx="57" cy="18" r="1.6" fill="var(--logo-dot)" />
          <circle cx="6" cy="37" r="1.4" fill="var(--logo-dot)" />
          <circle cx="58.5" cy="43" r="1.9" fill="var(--logo-dot)" />
          <circle cx="15" cy="6.5" r="1.3" fill="var(--logo-dot)" />
        </g>
      )}
      <rect x="28" y="50" width="8" height="6" rx="1" fill="var(--logo-stand)" />
      <rect x="21" y="55" width="22" height="4" rx="2" fill="var(--logo-stand)" />
      <rect x="9" y="23" width="46" height="28" rx="6" fill="var(--logo-body)" />
      <rect x="13.5" y="27" width="37" height="19.5" rx="3.5" fill="var(--logo-screen)" />
      <g className="logo__face" fill="none" stroke="var(--logo-face)" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.5 36.5l3-3.3 3 3.3M37.5 36.5l3-3.3 3 3.3" />
        <path d="M27.4 38.4a4.6 4.6 0 0 0 9.2 0" />
      </g>
      <g className="logo__hat">
        <g clipPath={`url(#${hatClip})`}>
          <path d="M43 3.5L31.5 25.5L50.5 22.8z" fill="var(--logo-hat)" />
          {/* Listras perpendiculares ao eixo do chapéu (inclinado 5,5°) */}
          <g transform="rotate(5.53 43 3.5)" fill="var(--logo-stripe)">
            <rect x="20" y="8.1" width="46" height="4.6" />
            <rect x="20" y="17.3" width="46" height="4.6" />
          </g>
        </g>
        <circle cx="43" cy="3.5" r="3.4" fill="var(--logo-pom)" />
      </g>
    </svg>
  )
}
