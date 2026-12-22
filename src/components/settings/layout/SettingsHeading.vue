<script setup lang="ts">
import { settingsHeading } from '@/theme/settings/layout'

import { useSettingsSections } from './sections'

/** The name of the open page and a sentence about it, at the top of what scrolls. */
const { title, purpose } = useSettingsSections()
const ui = settingsHeading()
</script>

<template>
  <header :class="ui.root()">
    <h1 :class="ui.title()">{{ title }}</h1>
    <p :class="ui.purpose()">{{ purpose }}</p>
  </header>
</template>
