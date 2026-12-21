<script setup lang="ts">
import type { FollowTarget } from '@/app/presence/types'
import IconButton from '@/components/ui/button/IconButton.vue'

import { useFollowToggle } from './follow'

/** Follows a person or an agent, or stops when it already does. */
const { target, name, following } = defineProps<{
  target: FollowTarget
  name: string
  following: FollowTarget | null
}>()
const emit = defineEmits<{ follow: [target: FollowTarget | null] }>()

const toggle = useFollowToggle(() => following)
</script>

<template>
  <IconButton
    :active="toggle.isOn(target)"
    :label="toggle.label(target, name)"
    @click="emit('follow', toggle.toggled(target))"
  >
    <icon-hugeicons-view class="size-3.5" />
  </IconButton>
</template>
