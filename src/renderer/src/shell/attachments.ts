// Imagens coladas ou arrastadas vão no pedido como "[imagem: caminho]"; na tela aparece a imagem

const MARK = /\[(?:imagem|image): ([^\]\n]+)\]\s?/g
const PICTURE = /\.(png|jpe?g|webp|gif|bmp)$/i

export const isPicture = (path: string): boolean => PICTURE.test(path)

export function attachmentsIn(text: string): { words: string; images: string[] } {
  const images = [...text.matchAll(MARK)].map((match) => match[1])
  return { words: images.length ? text.replace(MARK, '').trim() : text, images }
}
