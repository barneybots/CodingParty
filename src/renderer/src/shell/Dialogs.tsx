import { SaveWarning } from '../components/SaveWarning'
import { TipLayer } from '../components/TipLayer'
import { BackupsDialog } from '../dialogs/BackupsDialog'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { FlowDialog } from '../dialogs/FlowDialog'
import { ImageSetupDialog } from '../dialogs/ImageSetupDialog'
import { LandDialog } from '../dialogs/LandDialog'
import { NewExecutionDialog } from '../dialogs/NewExecutionDialog'
import { PromptsDialog } from '../dialogs/PromptsDialog'
import { RaceDialog } from '../dialogs/RaceDialog'
import { RolesDialog } from '../dialogs/RolesDialog'
import { RoutinesDialog } from '../dialogs/RoutinesDialog'
import { SettingsDialog } from '../dialogs/SettingsDialog'
import { SetupRunDialog } from '../dialogs/SetupRunDialog'
import { WindowAskDialog } from '../dialogs/WindowAskDialog'
import { PartituraExportDialog, PartituraImportDialog } from '../teams/PartituraDialogs'
import { TeamsDialog } from '../teams/TeamsDialog'

// Janelas para o que não cabe numa pergunta em linha
export const Dialogs = (): React.JSX.Element => (
  <>
    <SaveWarning />
    <BackupsDialog />
    <RolesDialog />
    <RoutinesDialog />
    <PromptsDialog />
    <NewExecutionDialog />
    <FlowDialog />
    <LandDialog />
    <RaceDialog />
    <PartituraExportDialog />
    <PartituraImportDialog />
    <TeamsDialog />
    <ImageSetupDialog />
    <SettingsDialog />
    <SetupRunDialog />
    <WindowAskDialog />
    <ConfirmDialog />
    <TipLayer />
  </>
)
