<script setup lang="ts">
import '@fontsource/cormorant-garamond/latin-500.css'
import '@fontsource/cormorant-garamond/latin-ext-500.css'
import '@fontsource/cormorant-garamond/cyrillic-500.css'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import bench from '@/assets/onboarding/bench.webp'
import chair from '@/assets/onboarding/chair.webp'
import shelf from '@/assets/onboarding/shelf.webp'
import table from '@/assets/onboarding/table.webp'
import workshop from '@/assets/onboarding/workshop.webp'
import { welcomeSite } from '@/theme/onboarding'

/**
 * The page the welcome's agents work on: the home page of a furniture workshop, made up but
 * finished as a real one. Its sections show one by one as they are written; `green` answers a
 * change asked in words, `enlarged` one asked by voice.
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

const { welcome, locale } = useI18n()
const ui = welcomeSite()

/** What the workshop sells, under names of its own that no language translates. */
const PIECES = [
  { name: 'Alma', price: 420, photo: chair },
  { name: 'Lund', price: 1150, photo: shelf },
  { name: 'Odde', price: 560, photo: bench }
]
const prices = computed(
  () =>
    new Intl.NumberFormat(locale.value, {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0
    })
)
</script>

<template>
  <div :class="ui.root()">
    <div :class="ui.section({ class: ui.nav() })" :data-on="shown > 0">
      <!-- The workshop's own name: the same in every language. -->
      <b :class="ui.name()">Vaelund</b>
      <span>{{ welcome.siteFurniture }}</span>
      <span>{{ welcome.siteWorkshop }}</span>
      <span>{{ welcome.siteContact }}</span>
    </div>
    <div :class="ui.section({ class: ui.hero() })" :data-on="shown > 1">
      <p :class="ui.title()" :data-green="green">{{ welcome.siteTitle }}</p>
      <span :class="ui.button()" :data-green="green">{{ welcome.siteButton }}</span>
    </div>
    <div :class="ui.section()" :data-on="shown > 2">
      <img :src="table" alt="" :class="ui.photo()" :data-enlarged="enlarged" />
    </div>
    <div :class="ui.section({ class: ui.pieces() })" :data-on="shown > 3">
      <span v-for="{ name, photo, price } in PIECES" :key="name" :class="ui.piece()">
        <img :src="photo" alt="" :class="ui.picture()" />
        <span :class="ui.label()">
          <span>{{ name }}</span>
          <span :class="ui.price()">{{ prices.format(price) }}</span>
        </span>
      </span>
    </div>
    <div :class="ui.section({ class: ui.band() })" :data-on="shown > 3">
      <p :class="ui.note()">{{ welcome.siteNote }}</p>
      <img :src="workshop" alt="" :class="ui.workshop()" />
    </div>
  </div>
</template>
