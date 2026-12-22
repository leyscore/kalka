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

type SettingsNavigationRequest = (action: () => void) => void
let requestNavigation: SettingsNavigationRequest | null = null

export function registerSettingsNavigation(request: SettingsNavigationRequest) {
  requestNavigation = request
  return () => {
    if (requestNavigation === request) requestNavigation = null
  }
}

export function openSettings(section?: SettingsSection): void {
  if (settingsOpen.value && (!section || section === settingsSection.value)) return
  const open = () => {
    if (section) settingsSection.value = section
    settingsOpen.value = true
  }
  if (settingsOpen.value && requestNavigation) requestNavigation(open)
  else open()
}

export function isSettingsSection(value: string): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section === value)
}

/** Closes Settings, asking first when a section holds unsaved edits. */
export function closeSettings(): void {
  if (!settingsOpen.value) return
  const close = () => {
    settingsOpen.value = false
  }
  if (requestNavigation) requestNavigation(close)
  else close()
}
