import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type { ReleaseInfo, UpdaterState } from '@/app/shell/updater/session'

import UpdatePrompt from './UpdatePrompt.vue'

const NOTES = `### Added

- Draw a **variable width** along a stroke, point by point.
- Open a \`.fig\` file from a link with \`?file=\`, and jump to a layer by name.

### Changed

- The first frames of a large document show before the rest of it is read.
- Settings open on a page of their own, with a search over all of them.

### Fixed

- A field that opens to be typed in takes the keyboard at once, also the second time.
- An image keeps its crop when its frame is resized.
- Install with the [\`kalka\` cask](https://formulae.brew.sh/cask/kalka) on a Mac without Rosetta.

### Performance

- Moving a frame among twenty thousand layers takes a third of the time.`

function release(changes: Partial<ReleaseInfo> = {}): ReleaseInfo {
  return { version: '0.3.0', currentVersion: '0.2.1', notes: NOTES, manual: false, ...changes }
}

interface Args {
  state: UpdaterState
  currentVersion: string
  installQuitsApp?: boolean
}

const meta = {
  title: 'App/Shell/Update Prompt',
  component: UpdatePrompt,
  parameters: { layout: 'centered' },
  args: { currentVersion: '0.2.1' },
  // As large as the window it fills.
  render: (args) => ({
    components: { UpdatePrompt },
    setup: () => ({ args }),
    template: `
      <div class="h-[520px] w-[560px] overflow-hidden rounded-lg border border-border">
        <UpdatePrompt v-bind="args" />
      </div>`
  })
} satisfies Meta<Args>

export default meta

const inState = (state: UpdaterState, args: Partial<Args> = {}): StoryObj<Args> => ({
  args: { state, ...args }
})

export const Checking = inState({ status: 'checking' })
export const UpToDate = inState({ status: 'up-to-date' })
export const CheckFailed = inState({ status: 'failed', step: 'check', error: 'No connection' })

export const Available = inState({ status: 'available', release: release() })
export const WithoutNotes = inState({ status: 'available', release: release({ notes: '' }) })
/** A copy that cannot replace itself, such as an unsigned one on a Mac, is downloaded again. */
export const DownloadByHand = inState({ status: 'available', release: release({ manual: true }) })
export const AvailableOnWindows = inState(
  { status: 'available', release: release() },
  { installQuitsApp: true }
)

export const Downloading = inState({
  status: 'downloading',
  release: release(),
  progress: { downloaded: 48_000_000, total: 120_000_000 }
})
export const DownloadingUnknownSize = inState({
  status: 'downloading',
  release: release(),
  progress: { downloaded: 48_000_000 }
})
export const DownloadFailed = inState({
  status: 'failed',
  step: 'download',
  release: release(),
  error: 'The connection was closed'
})

export const Installing = inState({ status: 'installing', release: release() })
export const Installed = inState({ status: 'installed', release: release() })
export const InstallFailed = inState({
  status: 'failed',
  step: 'install',
  release: release(),
  error: 'The signature does not match'
})
