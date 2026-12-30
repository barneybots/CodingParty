import { useEffect, useState } from 'react'

// Imagens reduzidas já carregadas (caminho e largura → data URL), para o gerador, os cartões
// dos agentes e o painel de atividade não pedirem a mesma imagem de novo
const imageCache = new Map<string, string | null>()

export function useImage(path: string | undefined, width: number): string | null {
  const key = path ? `${width}|${path}` : ''
  const [src, setSrc] = useState<string | null>(() => imageCache.get(key) ?? null)
  useEffect(() => {
    if (!path) return setSrc(null)
    if (imageCache.has(key)) return setSrc(imageCache.get(key)!)
    let alive = true
    window.spacepart.generator.image(path, width).then((url) => {
      if (imageCache.size > 200) imageCache.clear()
      imageCache.set(key, url)
      if (alive) setSrc(url)
    })
    return () => {
      alive = false
    }
  }, [key, path, width])
  return src
}
