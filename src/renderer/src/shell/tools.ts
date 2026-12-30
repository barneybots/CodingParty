import { useWorkspace } from '../store/workspace'
import { newTask } from './board'
import { BoardView, boardBadge } from './BoardView'
import { BrowserView, newPage } from './BrowserView'
import { register } from './commands'
import { CopiesView, newCopy, newRace } from './CopiesView'
import { FilesView } from './FilesView'
import { ImagesView, newGenerator } from './ImagesView'
import { newNote, NotesView } from './NotesView'
import { Activity, Brain, Pending, Usage } from './Panels'
import { setTab } from './Shell'
import { setPanel } from './Side'
import { Moved } from './Moved'
import { openSide, openTab } from './state'
import { TaskPanel } from './TaskPanel'
import { Teams } from './TeamsPanel'

// As ferramentas do projeto: cada uma com a aba ou o painel e os comandos dela

setTab('board', BoardView, boardBadge)
setTab('notes', NotesView)
setTab('copies', CopiesView)
setTab('files', FilesView)
setTab('browser', BrowserView)
setTab('images', ImagesView)

setPanel('task', TaskPanel)
setPanel('teams', Teams)
setPanel('migration', Moved)
setPanel('usage', Usage)
setPanel('activity', Activity)
setPanel('brain', Brain)
setPanel('pending', Pending)

const store = useWorkspace.getState

register(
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
