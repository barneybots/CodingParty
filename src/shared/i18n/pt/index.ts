// Junta as áreas num dicionário só (cada área tem as suas chaves, com o prefixo dela)
import common from './common'
import settings from './settings'
import home from './home'
import shell from './shell'
import agents from './agents'
import view from './view'
import execution from './execution'
import panels from './panels'
import main from './main'
import backend from './backend'
import ipc from './ipc'
import bus from './bus'
import agentsetup from './agentsetup'
import agenttext from './agenttext'
import con from './console'

export default {
  ...common,
  ...settings,
  ...home,
  ...shell,
  ...agents,
  ...view,
  ...execution,
  ...panels,
  ...main,
  ...backend,
  ...ipc,
  ...bus,
  ...agentsetup,
  ...agenttext,
  ...con
}
