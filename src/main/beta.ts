import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

// O Beta é outro app (electron-builder.beta.yml): fica ao lado do normal, com pasta de dados
// própria, e não recebe atualizações. Os projetos do normal são só lidos, na primeira abertura.
export const isBeta = app.getName() === 'CodingParty Beta'

// O app se chamava SpacePart: quem já usava continua com os dados em %APPDATA%\SpacePart
export function legacyData(): string | undefined {
  const legacy = join(app.getPath('appData'), 'SpacePart')
  return existsSync(legacy) && !existsSync(join(app.getPath('appData'), 'CodingParty')) ? legacy : undefined
}

// De onde vêm os projetos da versão 1.x
export const oldData = (): string =>
  isBeta && !process.env.SPACEPART_PROFILE_DIR ? legacyData() ?? join(app.getPath('appData'), 'CodingParty') : app.getPath('userData')
