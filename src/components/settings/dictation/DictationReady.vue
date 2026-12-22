<script setup lang="ts">
import { dictationSettings } from '@/theme/settings/dictation'

/** Says something can already transcribe. */
const ui = dictationSettings()
</script>

<template>
  <span :class="ui.state()"><span :class="ui.dot()" aria-hidden="true" /><slot /></span>
</template>
