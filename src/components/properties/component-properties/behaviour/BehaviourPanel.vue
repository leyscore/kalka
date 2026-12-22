<script setup lang="ts">
import { useBehaviour } from '@kalka/vue'

import BehaviourSection from './BehaviourSection.vue'

const { active, behaviour, ...edits } = useBehaviour()
</script>

<template>
  <BehaviourSection v-if="active" :behaviour="behaviour" :edits="edits" />
</template>
