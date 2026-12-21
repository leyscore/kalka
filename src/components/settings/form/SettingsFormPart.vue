<script setup lang="ts">
import { settingsFormPart } from '@/theme/settings/form'

/** Names a part of an editor, such as its model or its connection. */
const ui = settingsFormPart()
</script>

<template>
  <div :class="ui.root()">
    <p :class="ui.title()"><slot /></p>
    <div :class="ui.line()" />
  </div>
</template>
