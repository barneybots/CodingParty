import pt from './pt'
import en from './en'

// Tradução da interface, sem dependência: t('chave') devolve o texto no idioma atual.
// Os textos ficam em pt/<área>.ts (a referência) e en/<área>.ts (que precisa ter as mesmas chaves:
// se faltar uma, o typecheck acusa). Vale para o processo principal e para a interface, cada um
// com o seu idioma atual (a interface acompanha a preferência pelo store; o principal, por setLanguage).
//
//   t('settings.title')                         texto simples
//   t('dashboard.agents', { n: 3 })             troca {n} pelo valor
//   tn('dashboard.agentCount', 3)               usa a chave .one ou .other conforme a quantidade ({n} já vem)

export type Lang = 'pt' | 'en'
export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: 'pt', label: 'Português (Brasil)' },
  { id: 'en', label: 'English' }
]

export type Dict = typeof pt
export type Key = keyof Dict
// Chaves com plural: 'x.one' e 'x.other' viram a base 'x'
type PluralBase<K> = K extends `${infer B}.one` ? B : never
export type PluralKey = PluralBase<Key>
// Valor ausente (undefined) vira texto vazio
export type Vars = Record<string, string | number | undefined>

const DICTS: Record<Lang, Dict> = { pt, en }

let current: Lang = 'pt'
const listeners = new Set<(lang: Lang) => void>()

export const getLanguage = (): Lang => current
export const isLang = (value: unknown): value is Lang => value === 'pt' || value === 'en'

export function setLanguage(lang: Lang): void {
  if (!isLang(lang) || lang === current) return
  current = lang
  for (const fn of listeners) fn(lang)
}

export function onLanguageChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Idioma do Windows ("pt-BR", "pt-PT", "en-US"…): português fica em português, o resto em inglês
export const languageFromLocale = (locale: string | undefined): Lang => (/^pt\b/i.test(locale ?? '') ? 'pt' : 'en')

const fill = (text: string, vars?: Vars): string =>
  vars ? text.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name] ?? '') : all)) : text

export function translate(lang: Lang, key: Key, vars?: Vars): string {
  const text = DICTS[lang][key] ?? DICTS.pt[key] ?? key
  return fill(text, vars)
}

export function translatePlural(lang: Lang, key: PluralKey, n: number, vars?: Vars): string {
  const k = `${key}.${n === 1 ? 'one' : 'other'}` as Key
  return translate(lang, k, { n, ...vars })
}

export const t = (key: Key, vars?: Vars): string => translate(current, key, vars)
export const tn = (key: PluralKey, n: number, vars?: Vars): string => translatePlural(current, key, n, vars)

// Locale para datas e números (toLocaleString, Intl)
export const localeOf = (lang: Lang = current): string => (lang === 'en' ? 'en-US' : 'pt-BR')
