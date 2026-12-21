import { useLocalStorage, usePreferredDark } from '@vueuse/core'
import { computed, watch, watchEffect } from 'vue'

import type { RulerTheme } from '@kalka/core/canvas'
import { parseColor } from '@kalka/scene-graph/color'

import { getActiveEditorStoreOrNull, useActiveEditorStoreRef } from '@/app/editor/active-store'

export const APP_THEMES = ['dark', 'light', 'auto'] as const
export type AppTheme = (typeof APP_THEMES)[number]

/** The person's choice, where `auto` follows the system. */
const chosen = useLocalStorage<AppTheme>('kalka:theme', 'dark')
const prefersDark = usePreferredDark()

/** The theme on screen. */
export const resolvedAppTheme = computed(() => {
  if (chosen.value !== 'auto') return chosen.value
  return prefersDark.value ? 'dark' : 'light'
})

export function getAppTheme(): AppTheme {
  return chosen.value
}

export function setAppTheme(theme: AppTheme): void {
  chosen.value = theme
}

/** The page the theme shows on; there is none in a worker or a unit test. */
function page(): HTMLElement | null {
  return 'document' in globalThis ? document.documentElement : null
}

/**
 * The rulers are painted with the canvas, so their colors are read from the page's tokens. Each
 * name is written out: Tailwind leaves out of the stylesheet a token it finds nowhere.
 */
function rulerTheme(root: HTMLElement): RulerTheme {
  const style = getComputedStyle(root)
  const color = (token: string) => parseColor(style.getPropertyValue(token))
  return {
    background: color('--color-ruler-bg'),
    tick: color('--color-ruler-tick'),
    text: color('--color-ruler-text'),
    label: color('--color-ruler-label')
  }
}

function paintCanvas(): void {
  const root = page()
  const store = getActiveEditorStoreOrNull()
  if (!root || !store) return
  store.state.theme = resolvedAppTheme.value
  store.state.rulerTheme = rulerTheme(root)
  store.requestRepaint()
}

function paintPage(): void {
  const root = page()
  if (!root) return
  root.dataset.theme = resolvedAppTheme.value
  root.dataset.themeSetting = chosen.value
  root.style.colorScheme = resolvedAppTheme.value
}

/** Keeps the page and the canvas in the app's theme while the calling component lives. */
export function useAppTheme() {
  watchEffect(paintPage)
  // An editor can open after the theme was set, so a change of document repaints its canvas too.
  watch([useActiveEditorStoreRef(), resolvedAppTheme], paintCanvas, {
    immediate: true,
    flush: 'post'
  })

  const isLight = computed(() => resolvedAppTheme.value === 'light')
  return {
    theme: chosen,
    resolvedTheme: resolvedAppTheme,
    isLight,
    setTheme: setAppTheme,
    toggleTheme: () => setAppTheme(isLight.value ? 'dark' : 'light')
  }
}

// The first paint already has the theme, before any component is set up.
paintPage()
