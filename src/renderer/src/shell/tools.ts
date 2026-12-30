import { useWorkspace } from '../store/workspace'
import { newTask } from './board'
import { BoardView, boardBadge } from './BoardView'
import { BrowserView, newPage } from './BrowserView'
import { ChangesView } from './ChangesView'
import { register } from './commands'
import { CopiesView, newCopy, newRace } from './CopiesView'
import { targets } from './agents'
import { Connections, freeTerminal, Past, runProject } from './Extras'
import { FilesView } from './FilesView'
import { handoff, secondOpinion, sideQuestion } from './handoff'
import { divide, newTalk } from './open'
import { openSearch } from './Search'
import { ImagesView, newGenerator } from './ImagesView'
import { newNote, NotesView } from './NotesView'
import { Activity, Brain, Pending, Usage } from './Panels'
import { setTab } from './views'
import { setPanel } from './Side'
import { Moved } from './Moved'
import { openSide, openTab, say } from './state'
import { t } from '@shared/i18n'
import { tune } from './tune'
import { TaskPanel } from './TaskPanel'
import { Teams } from './TeamsPanel'

// As ferramentas do projeto: cada uma com a aba ou o painel e os comandos dela

setTab('changes', ChangesView)
setTab('board', BoardView, boardBadge)
setTab('notes', NotesView)
setTab('copies', CopiesView)
setTab('files', FilesView)
setTab('browser', BrowserView)
setTab('images', ImagesView)

setPanel('past', Past)
setPanel('connections', Connections)
setPanel('task', TaskPanel)
setPanel('teams', Teams)
setPanel('migration', Moved)
setPanel('usage', Usage)
setPanel('activity', Activity)
setPanel('brain', Brain)
setPanel('pending', Pending)

const store = useWorkspace.getState

// Com quem a pessoa está falando agora
const me = (run: (id: string) => unknown) => (): unknown => {
  const [agent] = targets()
  return agent && agent.data.kind !== 'shell' ? run(agent.id) : say(t('con.noAgent'))
}

register(
  { id: 'talk', pt: 'conversa', en: 'chat', run: () => newTalk(store().workspaceId) },
  { id: 'divide', pt: 'dividir', en: 'split', run: divide },
  { id: 'search', pt: 'buscar', en: 'search', anywhere: true, run: () => openSearch() },
  { id: 'changes', pt: 'mudancas', en: 'changes', run: () => openTab('changes') },
  { id: 'terminal', pt: 'terminal', en: 'terminal', run: freeTerminal },
  { id: 'start', pt: 'rodar', en: 'start', run: runProject },
  { id: 'ask', pt: 'pergunta', en: 'ask', run: (arg) => me((id) => sideQuestion(id, true, arg || undefined))() },
  { id: 'second', pt: 'segunda', en: 'second', run: me(secondOpinion) },
  { id: 'hand', pt: 'passar', en: 'handoff', run: me(handoff) },
  { id: 'model', pt: 'modelo', en: 'model', run: me((id) => tune(id, 'model')) },
  { id: 'effort', pt: 'esforco', en: 'effort', run: me((id) => tune(id, 'effort')) },
  { id: 'mode', pt: 'modo', en: 'mode', run: me((id) => tune(id, 'mode')) },
  { id: 'past', pt: 'antigas', en: 'past', run: () => openSide('past') },
  { id: 'links', pt: 'conexoes', en: 'connections', run: () => openSide('connections') },
  { id: 'teams', pt: 'equipes', en: 'teams', run: () => openSide('teams') },
  { id: 'task', pt: 'tarefa', en: 'task', run: (arg) => newTask(arg) },
  { id: 'board', pt: 'quadro', en: 'board', run: () => openTab('board') },
  { id: 'run', pt: 'execucao', en: 'run', run: () => useWorkspace.setState({ executionDialogOpen: true }) },
  { id: 'note', pt: 'nota', en: 'note', run: (arg) => newNote(arg) },
  { id: 'files', pt: 'arquivos', en: 'files', run: () => openTab('files') },
  { id: 'browser', pt: 'navegador', en: 'browser', run: (arg) => (arg || !store().nodes.some((node) => node.type === 'portal') ? newPage(arg) : openTab('browser')) },
  { id: 'image', pt: 'imagem', en: 'image', run: (arg) => (arg || !store().nodes.some((node) => node.type === 'generator') ? newGenerator(arg) : openTab('images')) },
  { id: 'copy', pt: 'copia', en: 'copy', run: (arg) => newCopy(arg) },
  { id: 'copies', pt: 'copias', en: 'copies', run: () => openTab('copies') },
  { id: 'race', pt: 'corrida', en: 'race', run: newRace },
  { id: 'usage', pt: 'uso', en: 'usage', run: () => openSide('usage') },
  { id: 'activity', pt: 'atividade', en: 'activity', run: () => openSide('activity') },
  { id: 'brain', pt: 'memoria', en: 'memory', run: () => openSide('brain') },
  { id: 'routine', pt: 'rotina', en: 'routine', run: () => store().setRoutinesDialogOpen(true) },
  { id: 'roles', pt: 'papeis', en: 'roles', run: () => store().setRolesDialogOpen(true) },
  { id: 'prompts', pt: 'pedidos', en: 'requests', run: () => store().setPromptsDialogOpen(true) },
  { id: 'score', pt: 'partitura', en: 'score', run: () => store().setPartituraExport({}) },
  { id: 'phone', pt: 'celular', en: 'phone', run: () => store().setSettingsOpen(true) }
)
