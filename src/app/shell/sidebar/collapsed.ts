import { useLocalStorage } from '@vueuse/core'

const SIDEBAR_COLLAPSED_KEY = 'kalka:home-sidebar-collapsed'

/**
 * Whether Home's sidebar shows its places as icons only. The choice is this device's, like the
 * theme, and outlives the session.
 */
export const homeSidebarCollapsed = useLocalStorage(SIDEBAR_COLLAPSED_KEY, false)

export function toggleHomeSidebar(): void {
  homeSidebarCollapsed.value = !homeSidebarCollapsed.value
}
