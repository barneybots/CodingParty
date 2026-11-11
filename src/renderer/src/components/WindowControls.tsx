import { useEffect, useState } from 'react'

// Minimizar, maximizar/restaurar e fechar, no canto da barra de título. Desenhados aqui (e não
// pelo Windows) para ficarem inteiros e alinhados com os outros ícones da barra.
export function WindowControls(): React.JSX.Element {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    void window.spacepart.window.control('state').then(setMaximized)
    return window.spacepart.window.onMaximized(setMaximized)
  }, [])

  const control = (action: 'minimize' | 'maximize' | 'close') => () => {
    void window.spacepart.window.control(action).then(setMaximized)
  }

  // Traços finos de 10 px, como os do Windows 11
  const glyph = (children: React.ReactNode): React.JSX.Element => (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true" shapeRendering="crispEdges">
      {children}
    </svg>
  )

  return (
    <div className="window-controls">
      <button className="window-controls__button" title="Minimizar" aria-label="Minimizar" onClick={control('minimize')}>
        {glyph(<path d="M0 5.5h10" />)}
      </button>
      <button
        className="window-controls__button"
        title={maximized ? 'Restaurar' : 'Maximizar'}
        aria-label={maximized ? 'Restaurar' : 'Maximizar'}
        onClick={control('maximize')}
      >
        {maximized
          ? glyph(
              <>
                <rect x="0.5" y="2.5" width="7" height="7" />
                <path d="M2.5 2.5V0.5h7v7h-2" />
              </>
            )
          : glyph(<rect x="0.5" y="0.5" width="9" height="9" />)}
      </button>
      <button
        className="window-controls__button window-controls__button--close"
        title="Fechar janela"
        aria-label="Fechar janela"
        onClick={control('close')}
      >
        {glyph(<path d="M0.5 0.5l9 9M9.5 0.5l-9 9" shapeRendering="geometricPrecision" />)}
      </button>
    </div>
  )
}
