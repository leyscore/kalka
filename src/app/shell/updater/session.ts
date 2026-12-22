import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater'
import { shallowRef, type ShallowRef } from 'vue'

import type { UpdateFailureStep } from './messages'
import type { DownloadProgress } from './progress'
import { requestRestartApproval } from './restart'

/** Why a macOS copy must be downloaded again: its signature, or where it is kept. */
export type ManualUpdateReason = 'unsigned' | 'other-volume'

export interface ReleaseInfo extends Pick<Update, 'version' | 'currentVersion'> {
  /** Markdown, from the version's section of `CHANGELOG.md`. */
  notes: string
  /** Why this macOS copy cannot install updates and is downloaded again instead. */
  manual?: ManualUpdateReason
}

/** After `installed`, on macOS and Linux, the new version starts with the next launch. */
type ReleaseState = { release: ReleaseInfo } & (
  | { status: 'available' | 'installing' | 'installed' }
  | { status: 'downloading'; progress: DownloadProgress }
)

export type UpdaterState =
  | { status: 'checking' | 'up-to-date' }
  | ReleaseState
  | { status: 'failed'; step: UpdateFailureStep; release?: ReleaseInfo; error: string }

/** The slice of a Tauri `Update` the window uses, and whether it must be installed by hand. */
export type PendingUpdate = Pick<
  Update,
  'version' | 'currentVersion' | 'body' | 'download' | 'install' | 'close'
> & { manual?: ManualUpdateReason }

/** What the session asks of the desktop app. */
export interface UpdaterBackend {
  check: () => Promise<PendingUpdate | null>
  /** False when somebody chose to keep a document open. */
  confirmRestart: () => Promise<boolean>
  relaunch: () => Promise<void>
  closeWindow: () => Promise<void>
  /** True on Windows, where confirming has to come before the installer runs. */
  installQuitsApp: boolean
}

export interface UpdaterSession {
  state: ShallowRef<UpdaterState>
  check: () => Promise<void>
  install: () => Promise<void>
  /** Hides the progress only. The download continues, and installing later picks it up. */
  cancel: () => void
  restart: () => Promise<void>
  /** Starts again from the step that failed, not from the beginning. */
  retry: () => Promise<void>
  dismiss: () => Promise<void>
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function describeRelease({
  version,
  currentVersion,
  body = '',
  manual
}: PendingUpdate): ReleaseInfo {
  return { version, currentVersion, notes: body.trim(), manual }
}

/**
 * The release being offered and its download. Tauri cannot abort a download, so it outlives the
 * install that started it, and the next install picks it up where it is.
 */
class Offer {
  readonly release: ReleaseInfo
  private readonly progress: DownloadProgress = { downloaded: 0 }
  private download: Promise<void> | null = null
  /** Called as the download advances, while an install watches it. */
  private onProgress: (() => void) | null = null

  constructor(readonly update: PendingUpdate) {
    this.release = describeRelease(update)
  }

  get downloading(): UpdaterState {
    return { status: 'downloading', release: this.release, progress: { ...this.progress } }
  }

  private receive(event: DownloadEvent) {
    if (event.event === 'Finished') return
    if (event.event === 'Started') this.progress.total = event.data.contentLength
    else this.progress.downloaded += event.data.chunkLength
    this.onProgress?.()
  }

  /** Forgets the download, so the next install starts another. */
  discardDownload() {
    this.download = null
    this.progress.downloaded = 0
    this.progress.total = undefined
  }

  /** Joins the download, starting it when there is none; a failed one is never joined again. */
  fetch(onProgress: () => void): Promise<void> {
    this.onProgress = onProgress
    this.download ??= this.update
      .download((event) => this.receive(event))
      .catch((error: unknown) => {
        this.discardDownload()
        throw error
      })
    return this.download
  }
}

export function createUpdaterSession(backend: UpdaterBackend): UpdaterSession {
  const state = shallowRef<UpdaterState>({ status: 'checking' })
  let offer: Offer | null = null
  /** The install on screen: cancelling or dismissing drops it, and what it awaited is then ignored. */
  let running: symbol | null = null
  let restarting = false

  function show(next: UpdaterState) {
    state.value = next
  }

  function fail(step: UpdateFailureStep, error: unknown, release?: ReleaseInfo) {
    show({ status: 'failed', step, release, error: errorText(error) })
  }

  async function withdraw() {
    const { update } = offer ?? {}
    offer = null
    running = null
    await update?.close()
  }

  async function check() {
    show({ status: 'checking' })
    try {
      await withdraw()
      const update = await backend.check()
      offer = update && new Offer(update)
      show(offer ? { status: 'available', release: offer.release } : { status: 'up-to-date' })
    } catch (error) {
      fail('check', error)
    }
  }

  async function install() {
    const current = offer
    if (!current || current.release.manual) return
    if (state.value.status !== 'available' && state.value.status !== 'failed') return
    const { release, update } = current
    const run = Symbol('install')
    const isRunning = () => running === run
    running = run

    let step: UpdateFailureStep = 'download'
    try {
      show(current.downloading)
      await current.fetch(() => isRunning() && show(current.downloading))
      if (!isRunning()) return

      step = 'install'
      if (backend.installQuitsApp) {
        // On Windows the documents must be closed first. The person may cancel the update while
        // that question is open, and that decision stands whatever the answer.
        const approved = await backend.confirmRestart()
        if (!isRunning()) return
        if (!approved) {
          running = null
          show({ status: 'available', release })
          return
        }
      }

      show({ status: 'installing', release })
      await update.install().catch((error: unknown) => {
        current.discardDownload()
        throw error
      })
      show({ status: 'installed', release })
    } catch (error) {
      if (!isRunning()) return
      fail(step, error, release)
    }
    running = null
  }

  function cancel() {
    if (state.value.status !== 'downloading') return
    running = null
    show({ status: 'available', release: state.value.release })
  }

  async function restart() {
    if (state.value.status !== 'installed' || restarting) return
    const { release } = state.value
    restarting = true
    try {
      if (await backend.confirmRestart()) await backend.relaunch()
    } catch (error) {
      fail('restart', error, release)
    } finally {
      restarting = false
    }
  }

  async function retry() {
    if (state.value.status !== 'failed') return
    const { step, release } = state.value
    if (!offer || !release) return check()
    if (step !== 'restart') return install()
    show({ status: 'installed', release })
    return restart()
  }

  async function dismiss() {
    if (state.value.status === 'installing') return
    await withdraw()
    await backend.closeWindow()
  }

  return { state, check, install, cancel, restart, retry, dismiss }
}

export function createTauriUpdaterBackend(): UpdaterBackend {
  return {
    check: async () => (await import('@tauri-apps/plugin-updater')).check(),
    confirmRestart: requestRestartApproval,
    relaunch: async () => (await import('@tauri-apps/plugin-process')).relaunch(),
    closeWindow: async () => (await import('@tauri-apps/api/window')).getCurrentWindow().close(),
    installQuitsApp: navigator.userAgent.includes('Windows')
  }
}
