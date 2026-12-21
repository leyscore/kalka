import type { Component } from 'vue'
import NumberIcon from '~icons/hugeicons/hash'
import ColorIcon from '~icons/hugeicons/palette'
import BooleanIcon from '~icons/hugeicons/toggle-left'
import TextIcon from '~icons/hugeicons/type'

import type { VariableType } from '@kalka/scene-graph'

/** How each type of variable is shown wherever one is listed: its icon and its messages. */
export const TOKEN_TYPES = {
  COLOR: { icon: ColorIcon, label: 'color', hint: 'colorHint' },
  FLOAT: { icon: NumberIcon, label: 'number', hint: 'numberHint' },
  STRING: { icon: TextIcon, label: 'text', hint: 'textHint' },
  BOOLEAN: { icon: BooleanIcon, label: 'boolean', hint: 'booleanHint' }
} as const satisfies Record<VariableType, { icon: Component; label: string; hint: string }>

/** The types in the order menus list them. */
export const TOKEN_TYPE_ORDER = ['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'] as const
