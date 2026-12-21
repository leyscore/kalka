import type { Component } from 'vue'

import type { Tool } from '@kalka/vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { ToolbarTheme } from '@/theme/toolbar'

export interface ToolbarActionItem {
  icon: Component
  label: string
  action: () => void
}

export type ToolbarUI = ThemeUI<ToolbarTheme>

export type ToolLabels = Record<Tool, string>
export type ToolIconMap = Record<Tool, Component>
