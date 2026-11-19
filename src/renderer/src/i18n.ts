import { useMemo } from 'react'
import { localeOf, setLanguage, translate, translatePlural, type Key, type Lang, type PluralKey, type Vars } from '@shared/i18n'
import { useWorkspace } from './store/workspace'

// Tradução na interface. Nos componentes, use o hook: ele faz o componente desenhar de novo quando
// o idioma muda nas Configurações (sem reiniciar o app).
//
//   const { t, tn } = useT()
//   <button>{t('common.save')}</button>
//
// Fora de componentes (store, ações, avisos), use t e tn de '@shared/i18n': eles seguem o idioma
// atual, que fica sincronizado com a preferência logo abaixo.

export interface Translator {
  lang: Lang
  locale: string
  t(key: Key, vars?: Vars): string
  tn(key: PluralKey, n: number, vars?: Vars): string
}

export function useT(): Translator {
  const lang = useWorkspace((s) => s.prefs.language)
  return useMemo(
    () => ({
      lang,
      locale: localeOf(lang),
      t: (key, vars) => translate(lang, key, vars),
      tn: (key, n, vars) => translatePlural(lang, key, n, vars)
    }),
    [lang]
  )
}

// Idioma global (t e tn de '@shared/i18n') e o atributo lang da página acompanham a preferência
// O store muda o tempo todo (terminais, atividade): só mexe na página quando o idioma muda de fato
let synced: Lang | undefined
function sync(lang: Lang): void {
  if (lang === synced) return
  synced = lang
  setLanguage(lang)
  document.documentElement.lang = lang === 'en' ? 'en' : 'pt-BR'
}
sync(useWorkspace.getState().prefs.language)
useWorkspace.subscribe((s) => sync(s.prefs.language))
