<script setup lang="ts">
import { useI18n } from '@kalka/vue'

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
      <span :class="ui.photo()" data-photo="table">
        <svg viewBox="0 0 200 120" :class="ui.piece()">
          <path d="M22 38h156v9H22zM38 47h9l-6 61h-6zM153 47h9l3 61h-6z" />
          <path d="M88 38c-3-9-3-14 0-20h24c3 6 3 11 0 20z" opacity=".55" />
        </svg>
      </span>
      <span :class="ui.photo()" data-photo="chair">
        <svg viewBox="0 0 100 120" :class="ui.piece()">
          <path d="M28 12h6v96h-6zM28 20h36v7H28zM28 34h36v6H28zM64 12h6v96h-6zM24 62h52v8H24z" />
        </svg>
      </span>
      <span :class="ui.photo()" data-photo="shelf">
        <svg viewBox="0 0 100 120" :class="ui.piece()">
          <path d="M20 10h5v100h-5zM75 10h5v100h-5zM25 16h50v5H25zM25 46h50v5H25zM25 76h50v5H25z" />
          <path d="M32 28h6v18h-6zM40 24h5v22h-5zM56 62h12v14H56z" opacity=".55" />
        </svg>
      </span>
    </div>
    <div :class="ui.section({ class: ui.band() })" :data-on="shown > 3">
      <p :class="ui.note()">{{ welcome.siteNote }}</p>
    </div>
  </div>
</template>
