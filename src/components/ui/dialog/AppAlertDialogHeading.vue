<script setup lang="ts">
import { AlertDialogTitle } from 'reka-ui'
</script>

<template>
  <!-- An alert is answered with its own buttons, so its title row has no close button. -->
  <header class="border-b border-border px-4 py-3">
    <AlertDialogTitle class="text-md font-semibold text-surface"><slot /></AlertDialogTitle>
  </header>
</template>
