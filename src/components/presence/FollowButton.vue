<script setup lang="ts">
import type { FollowTarget } from '@/app/presence/types'
import IconButton from '@/components/ui/button/IconButton.vue'

import { useFollowToggle } from './follow'

/** Follows a person or an agent, or stops when it already does. */
const { target, name } = defineProps<{ target: FollowTarget; name: string }>()

const { isOn, label, toggle } = useFollowToggle()
</script>

<template>
  <IconButton :active="isOn(target)" :label="label(target, name)" @click="toggle(target)">
    <icon-hugeicons-view class="size-3.5" />
  </IconButton>
</template>
