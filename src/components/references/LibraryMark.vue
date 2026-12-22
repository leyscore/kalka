<script setup lang="ts">
import { computed } from 'vue'

import type { ReferenceLibraryKey } from '@/app/settings/preferences/choices'
import inspoLogo from '@/assets/libraries/inspo.svg'
import mobbinLogo from '@/assets/libraries/mobbin.svg'
import referoLogo from '@/assets/libraries/refero.png'
import { libraryMark } from '@/theme/references/libraries'

/** A design-reference library's logo, as its website publishes it. */
defineOptions({ inheritAttrs: false })
const { library } = defineProps<{ library: ReferenceLibraryKey }>()

const LOGOS: Record<ReferenceLibraryKey, string> = {
  inspo: inspoLogo,
  mobbin: mobbinLogo,
  refero: referoLogo
}
const mark = computed(() => libraryMark({ library }))
</script>

<template>
  <span :class="mark.root({ class: String($attrs.class ?? '') })" aria-hidden="true">
    <img :src="LOGOS[library]" alt="" :class="mark.logo()" />
  </span>
</template>
