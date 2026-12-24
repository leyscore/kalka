import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

import { app } from 'electron'
import electronUpdater, { type ProgressInfo, type UpdateInfo } from 'electron-updater'

import { EXPERIMENTAL } from '../edition'
import { emit, registerAll, type CallContext } from '../ipc'
import { canSelfUpdateSignature } from './signature'
import { canReplaceInPlace } from './update-location'
import { markExiting } from './windows'

const { autoUpdater } = electronUpdater

/** Set once an update is on disk; restarting then installs it instead of relaunching. */
let downloaded = false
/** Why Squirrel.Mac turned the downloaded update down; it reports this after the download. */
let installError: Error | null = null

let signatureUpdates: Promise<boolean> | null = null

/** Why a macOS copy cannot install updates and must be downloaded again instead. */
type ManualReason = 'unsigned' | 'other-volume'

function signatureAllowsUpdates(bundle: string): Promise<boolean> {
  signatureUpdates ??= (async () => {
    try {
      const { stderr } = await promisify(execFile)('/usr/bin/codesign', ['-dv', bundle])
      return canSelfUpdateSignature(stderr)
    } catch {
      return false
    }
  })()
  return signatureUpdates
}

async function manualReason(): Promise<ManualReason | undefined> {
  if (process.platform !== 'darwin') return undefined
  // The executable sits in Kalka.app/Contents/MacOS.
  const bundle = join(dirname(app.getPath('exe')), '..', '..')
  if (!(await signatureAllowsUpdates(bundle))) return 'unsigned'
  return (await canReplaceInPlace(bundle, app.getPath('temp'))) ? undefined : 'other-volume'
}

/** The release's notes as Markdown: one text, or one per version skipped over. */
function releaseNotes(info: UpdateInfo): string {
  const notes = info.releaseNotes
  if (!notes) return ''
  if (typeof notes === 'string') return notes
  return notes.map((note) => note.note ?? '').join('\n\n')
}

/** Quits into the installer when an update is waiting; false when there is none. */
export function installDownloadedUpdate(): boolean {
  if (!downloaded) return false
  // Quitting would wait for Squirrel.Mac forever once it has refused the update.
  if (installError) throw installError
  markExiting()
  autoUpdater.quitAndInstall(false, true)
  return true
}

/**
 * Updates from the release feed `electron-builder` writes into the app (`publish` in
 * `electron/package.json`). Checking and downloading wait for the Software Update window to ask;
 * a downloaded update installs when the app restarts or quits.
 */
export function registerUpdaterHandlers(): void {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = null
  // Without a listener the updater's errors are thrown in the main process instead of reported.
  autoUpdater.on('error', (error) => {
    installError = error
  })

  registerAll(
    {
      async check() {
        // A development build has no feed and no signature to check an update against.
        if (!app.isPackaged) return null
        // Kalka Experimental is built by hand from `next` and has no feed; Kalka's would replace it.
        if (EXPERIMENTAL) return null
        const result = await autoUpdater.checkForUpdates()
        if (!result?.isUpdateAvailable) return null
        return {
          version: result.updateInfo.version,
          currentVersion: app.getVersion(),
          body: releaseNotes(result.updateInfo),
          manual: await manualReason()
        }
      },
      async download({ sender }: CallContext) {
        // A downloaded update installs on quit, so a copy that cannot take one never gets it.
        const manual = await manualReason()
        if (manual) throw new Error(`This copy of Kalka cannot update itself (${manual})`)
        const progress = ({ total, delta }: ProgressInfo) =>
          emit(sender, 'updater:progress', { total, delta })
        autoUpdater.on('download-progress', progress)
        try {
          installError = null
          await autoUpdater.downloadUpdate()
          downloaded = true
        } finally {
          autoUpdater.off('download-progress', progress)
        }
      },
      install() {
        // Windows installs by running the installer, which quits the app; elsewhere the update
        // waits on disk for the restart.
        if (process.platform === 'win32') installDownloadedUpdate()
      }
    },
    'updater'
  )
}
