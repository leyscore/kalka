<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import chair from '@/assets/onboarding/chair.svg'
import shelf from '@/assets/onboarding/shelf.svg'
import table from '@/assets/onboarding/table.svg'
import { welcomeSite } from '@/theme/onboarding'

/**
 * The page the welcome's agents work on: the home page of a furniture workshop, as any site they
 * would be asked for. Its sections show one by one as they are written; `green` answers a change
 * asked in words, `enlarged` one asked by voice.
 */
const {
  shown,
  green = false,
  enlarged = false
} = defineProps<{
  /** How many of the page's sections are on the canvas yet. */
  shown: number
  green?: boolean
  enlarged?: boolean
}>()

const { welcome } = useI18n()
const ui = welcomeSite()
/** What the workshop makes, each drawn in the ink of its photo. */
const PIECES = { table, chair, shelf }
</script>

<template>
  <div :class="ui.root()">
    <div :class="ui.section({ class: ui.nav() })" :data-on="shown > 0">
      <!-- The workshop's own name: the same in every language. -->
      <b :class="ui.name()">Atelier Nord</b>
      <span>{{ welcome.siteFurniture }}</span>
      <span>{{ welcome.siteWorkshop }}</span>
      <span>{{ welcome.siteContact }}</span>
    </div>
    <div :class="ui.section({ class: ui.hero() })" :data-on="shown > 1">
      <p :class="ui.title()" :data-green="green">{{ welcome.siteTitle }}</p>
      <span :class="ui.button()">{{ welcome.siteButton }}</span>
    </div>
    <div :class="ui.section({ class: ui.photos() })" :data-on="shown > 2" :data-enlarged="enlarged">
      <span v-for="(drawing, piece) in PIECES" :key="piece" :class="ui.photo()" :data-photo="piece">
        <span :class="ui.piece()" :style="{ '--piece': `url(${JSON.stringify(drawing)})` }" />
      </span>
    </div>
    <div :class="ui.section({ class: ui.band() })" :data-on="shown > 3">
      <p :class="ui.note()">{{ welcome.siteNote }}</p>
    </div>
  </div>
</template>
