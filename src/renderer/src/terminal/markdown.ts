import DOMPurify from 'dompurify'
import { marked } from 'marked'

// Markdown das respostas vira HTML; o DOMPurify tira scripts e atributos perigosos antes de mostrar
export function renderMarkdown(text: string): string {
  const html = marked.parse(text, { async: false, gfm: true, breaks: true })
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] })
}
