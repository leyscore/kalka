import { describe, expect, test } from 'bun:test'

import type { DownloadEvent } from '@tauri-apps/plugin-updater'

import {
  createUpdaterSession,
  type PendingUpdate,
  type UpdaterBackend
} from '@/app/shell/updater/session'

import { expectDefined } from '#tests/helpers/assert'

interface Desk {
  /** Answers each check, in turn; the last answer goes on being given. */
  checks?: ('update' | 'manual' | 'nothing' | Error)[]
  /** What the editor answers when its documents must close; by hand when not given. */
  closing?: () => Promise<boolean>
  /** True on Windows, where the installer closes the app. */
  installQuitsApp?: boolean
  install?: () => Promise<void>
}

/** A Software Update window on a desktop where downloads go on as the test says. */
function openWindow({
  checks = ['update'],
  closing = async () => true,
  installQuitsApp = false,
  install = async () => undefined
}: Desk = {}) {
  const did: string[] = []
  const downloads: {
    tell: (event: DownloadEvent) => void
    end: ReturnType<typeof Promise.withResolvers<undefined>>
  }[] = []
  const update: PendingUpdate = {
    version: '2.0.0',
    currentVersion: '1.9.0',
    body: '\n### Fixed\n\n- A bug.\n',
    download(tell = () => undefined) {
      did.push('download')
      const end = Promise.withResolvers<undefined>()
      downloads.push({ tell, end })
      return end.promise
    },
    async install() {
      did.push('install')
      await install()
    },
    close: async () => void did.push('release')
  }
  const backend: UpdaterBackend = {
    installQuitsApp,
    async check() {
      const answer = checks.length > 1 ? checks.shift() : checks[0]
      if (answer instanceof Error) throw answer
      return answer === 'nothing'
        ? null
        : { ...update, manual: answer === 'manual' ? 'other-volume' : undefined }
    },
    confirmRestart() {
      did.push('ask')
      return closing()
    },
    relaunch: async () => void did.push('relaunch'),
    closeWindow: async () => void did.push('close')
  }
  const session = createUpdaterSession(backend)
  const latest = () => expectDefined(downloads.at(-1), 'a download')
  return {
    session,
    did,
    status: () => session.state.value.status,
    receive: (chunkLength: number) => latest().tell({ event: 'Progress', data: { chunkLength } }),
    size: (contentLength: number) => latest().tell({ event: 'Started', data: { contentLength } }),
    finish: () => latest().end.resolve(),
    lose: (reason: string) => latest().end.reject(new Error(reason)),
    /** From opening the window to the update installed, or as far as it gets. */
    async upToInstall() {
      await session.check()
      const installing = session.install()
      latest().end.resolve()
      await installing
    }
  }
}

describe('looking for an update', () => {
  test('shows the release with its notes', async () => {
    const { session } = openWindow()
    expect(session.state.value).toEqual({ status: 'checking' })
    await session.check()
    const notes = '### Fixed\n\n- A bug.'
    expect(session.state.value).toEqual({
      status: 'available',
      release: { version: '2.0.0', currentVersion: '1.9.0', notes, manual: undefined }
    })
  })

  test('says when there is none', async () => {
    const { session } = openWindow({ checks: ['nothing'] })
    await session.check()
    expect(session.state.value).toEqual({ status: 'up-to-date' })
  })

  test('says why it failed, and looks again when asked to', async () => {
    const { session, status } = openWindow({ checks: [new Error('No network'), 'update'] })
    await session.check()
    expect(session.state.value).toMatchObject({ step: 'check', error: 'No network' })
    await session.retry()
    expect(status()).toBe('available')
  })

  test('leaves the download to the person where this copy cannot install it', async () => {
    const { session, status, did } = openWindow({ checks: ['manual'] })
    await session.check()
    await session.install()
    expect(status()).toBe('available')
    expect(did).toEqual([])
  })

  test('lets go of the update when the window is dismissed', async () => {
    const { session, did } = openWindow()
    await session.check()
    await session.dismiss()
    expect(did).toEqual(['release', 'close'])
  })
})

describe('downloading', () => {
  test('counts what arrives, of a size known or not', async () => {
    const { session, receive, size } = openWindow()
    await session.check()
    void session.install()
    receive(3)
    expect(session.state.value).toMatchObject({ progress: { downloaded: 3 } })
    size(10)
    receive(4)
    expect(session.state.value).toMatchObject({
      status: 'downloading',
      progress: { downloaded: 7, total: 10 }
    })
  })

  test('goes on out of sight once cancelled, for the next install to join', async () => {
    const { session, status, did, receive, finish } = openWindow()
    await session.check()
    const cancelled = session.install()
    receive(3)
    session.cancel()
    receive(4)
    expect(status()).toBe('available')

    const again = session.install()
    expect(session.state.value).toMatchObject({ progress: { downloaded: 7 } })
    finish()
    await Promise.all([cancelled, again])
    expect([status(), did]).toEqual(['installed', ['download', 'install']])
  })

  test('installs nothing when it ends after it was cancelled', async () => {
    const { session, status, did, finish } = openWindow()
    await session.check()
    const cancelled = session.install()
    session.cancel()
    finish()
    await cancelled
    expect([status(), did]).toEqual(['available', ['download']])
  })

  test('starts again from nothing after a failure', async () => {
    const { session, status, did, receive, lose, finish } = openWindow()
    await session.check()
    const failing = session.install()
    receive(3)
    lose('Connection lost')
    await failing
    expect(session.state.value).toMatchObject({
      status: 'failed',
      step: 'download',
      error: 'Connection lost',
      release: { version: '2.0.0' }
    })
    const again = session.retry()
    expect(session.state.value).toMatchObject({ progress: { downloaded: 0 } })
    finish()
    await again
    expect([status(), did]).toEqual(['installed', ['download', 'download', 'install']])
  })
})

describe('restarting on an update already installed', () => {
  test('waits to be asked, and for the documents to close', async () => {
    const { session, did, upToInstall } = openWindow()
    await upToInstall()
    expect(did).toEqual(['download', 'install'])
    await session.restart()
    expect(did.slice(2)).toEqual(['ask', 'relaunch'])
  })

  test('does not happen when a document stays open', async () => {
    const { session, status, did, upToInstall } = openWindow({ closing: async () => false })
    await upToInstall()
    await session.restart()
    expect([status(), did.at(-1)]).toEqual(['installed', 'ask'])
  })

  test('asks about the documents once, however often it is pressed', async () => {
    const answer = Promise.withResolvers<boolean>()
    const { session, did, upToInstall } = openWindow({ closing: () => answer.promise })
    await upToInstall()
    const presses = [session.restart(), session.restart()]
    answer.resolve(true)
    await Promise.all(presses)
    expect(did.slice(2)).toEqual(['ask', 'relaunch'])
  })
})

describe('installing', () => {
  test('says why it failed, and of which release', async () => {
    const install = async () => {
      throw new Error('Bad signature')
    }
    const { session, upToInstall } = openWindow({ install })
    await upToInstall()
    expect(session.state.value).toMatchObject({
      status: 'failed',
      step: 'install',
      error: 'Bad signature',
      release: { version: '2.0.0' }
    })
  })

  // There the installer quits the app, so the documents close first or it does not start.
  const agree = async () => true
  const refuse = async () => false
  const fail = async (): Promise<boolean> => {
    throw new Error('No editor')
  }
  test.each([
    ['starts once they agreed', agree, 'installed', ['download', 'ask', 'install']],
    ['does not start when one stays open', refuse, 'available', ['download', 'ask']],
    ['does not start when the editor cannot answer', fail, 'failed', ['download', 'ask']]
  ] as const)('on Windows, %s', async (_, closing, ends, steps) => {
    const { status, did, upToInstall } = openWindow({ installQuitsApp: true, closing })
    await upToInstall()
    expect(status()).toBe(ends)
    expect(did).toEqual([...steps])
  })

  test('on Windows, a cancel while the documents are asked about wins', async () => {
    const answer = Promise.withResolvers<boolean>()
    const asked = Promise.withResolvers<undefined>()
    const { session, status, did, upToInstall } = openWindow({
      installQuitsApp: true,
      closing() {
        asked.resolve(undefined)
        return answer.promise
      }
    })
    const installing = upToInstall()
    await asked.promise
    session.cancel()
    answer.resolve(true)
    await installing
    expect([status(), did]).toEqual(['available', ['download', 'ask']])
  })
})
