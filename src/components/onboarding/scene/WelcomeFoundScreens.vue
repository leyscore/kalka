<script setup lang="ts">
import { welcomeFound } from '@/theme/onboarding'

/** Four screens an agent found, as small drawings: a calendar, a photo, a list, a confirmation. */
const { chosen } = defineProps<{
  /** Whether the person has picked one yet. */
  chosen: boolean
}>()
const ui = welcomeFound()
const DAYS = 28
const PICKED_DAY = 17
</script>

<template>
  <div :class="ui.root()" aria-hidden="true">
    <span :class="ui.screen({ class: ui.calendar() })">
      <span :class="ui.bar()" />
      <span :class="ui.days()">
        <span v-for="day in DAYS" :key="day" :class="ui.day()" :data-picked="day === PICKED_DAY" />
      </span>
    </span>
    <span :class="ui.screen({ class: ui.photo() })" :data-chosen="chosen">
      <span :class="ui.picture()" />
      <span :class="ui.bar()" />
    </span>
    <span :class="ui.screen({ class: ui.list() })">
      <span v-for="row in 3" :key="row" :class="ui.row()">
        <span :class="ui.thumb()" /><span :class="ui.bar()" />
      </span>
    </span>
    <span :class="ui.screen({ class: ui.done() })">
      <span :class="ui.tick()" />
      <span :class="ui.bar()" />
      <span :class="ui.bar({ class: ui.short() })" />
    </span>
  </div>
</template>
