import { ref } from 'vue'

/** The pages of Settings, in the sidebar's order; `tools` opens from the agent's or MCP's. */
export const SETTINGS_SECTIONS = [
  'server',
  'appearance',
  'editing',
  'shortcuts',
  'ai',
  'agent',
  'mcp',
  'tools',
  'skills',
  'dictation',
  'usage',
  'storage',
  'media',
  'updates',
  'diagnostics'
] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

/** Settings is a page of its own at `/settings/<section>`; `route.ts` keeps the address in step. */
export const settingsOpen = ref(false)
export const settingsSection = ref<SettingsSection>('appearance')

/** Runs `go`, which takes the person off the page on show, now or once they agree to it. */
type LeaveGuard = (go: () => void) => void
const leaveFreely: LeaveGuard = (go) => go()
let leavePage = leaveFreely

/** Lets the page on show hold back whoever leaves it, until the returned function is called. */
export function guardSettingsPage(guard: LeaveGuard): () => void {
  leavePage = guard
  return () => {
    // The next page may have put its own guard there already.
    if (leavePage === guard) leavePage = leaveFreely
  }
}

export function openSettings(section?: SettingsSection): void {
  const target = section ?? settingsSection.value
  if (!settingsOpen.value) {
    settingsSection.value = target
    settingsOpen.value = true
  } else if (target !== settingsSection.value) {
    leavePage(() => {
      settingsSection.value = target
      settingsOpen.value = true
    })
  }
}

export function isSettingsSection(value: string): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section === value)
}

/** Closes Settings, asking first when a section holds unsaved edits. */
export function closeSettings(): void {
  if (!settingsOpen.value) return
  leavePage(() => {
    settingsOpen.value = false
  })
}
