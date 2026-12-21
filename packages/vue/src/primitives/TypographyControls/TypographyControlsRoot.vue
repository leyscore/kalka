<script setup lang="ts">
import { pick } from 'es-toolkit/object'
import type { AcceptableValue } from 'reka-ui'

import { useTypography, type TypographyFontLoader } from '#vue/controls/typography/use'

const { fontLoader } = defineProps<{ fontLoader?: TypographyFontLoader }>()

const typography = useTypography({ fontLoader })

// Handed over as refs, not read here, so a change re-renders only the field that shows it.
const state = pick(typography, [
  'node',
  'weights',
  'missingFonts',
  'hasMissingFonts',
  'activeFormatting',
  'listType'
])

type Alignment = Parameters<typeof typography.setAlign>[0]

const actions = {
  ...pick(typography, [
    'setFamily',
    'previewFamily',
    'setWeight',
    'previewWeight',
    'previewText',
    'setDirection',
    'setVerticalAlign',
    'setTextCase',
    'setTruncation',
    'setFontFeature',
    'setListType',
    'updateProp',
    'commitProp',
    'toggleBold',
    'toggleItalic',
    'toggleDecoration'
  ]),
  /** Takes a toggle group's value: pressing the current alignment clears it, which keeps it. */
  align(value: AcceptableValue) {
    if (value) typography.setAlign(value as Alignment)
  },
  /** Takes a toggle group's list of the marks that are on. */
  formatting(marks: AcceptableValue | AcceptableValue[]) {
    if (Array.isArray(marks)) typography.onFormattingChange(marks as string[])
  }
}
</script>

<template>
  <slot v-bind="{ ...state, actions }" />
</template>
