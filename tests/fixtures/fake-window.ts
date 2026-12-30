// Uma janela de mentira, para testar o estado da tela sem abrir o app. Importar antes do estado.
export const nothing: any = new Proxy(() => undefined, { get: (_, key) => (key === 'then' ? () => nothing : nothing), apply: () => nothing })
Object.assign(globalThis, {
  window: Object.assign(globalThis, { spacepart: nothing, addEventListener() {} }),
  document: { hidden: true, documentElement: { classList: { toggle() {} } }, querySelector: () => null, hasFocus: () => true, addEventListener() {} },
  localStorage: { getItem: () => null, setItem() {} },
  requestAnimationFrame: () => 0
})

// O relógio das animações da tela roda enquanto o app está aberto; aqui ele não pode segurar o teste
const every = globalThis.setInterval
globalThis.setInterval = ((...args: Parameters<typeof every>) => every(...args).unref()) as typeof every
Object.assign(globalThis, { location: { hash: '' } })
