import type { SpacePartApi } from './index'

declare global {
  interface Window {
    spacepart: SpacePartApi
  }
}

export {}
