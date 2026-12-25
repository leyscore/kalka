<script setup lang="ts">
import { computed } from 'vue'

import { useMediaMessages } from '@kalka/vue'

import { drawingKeyRequest } from '@/app/editor/drawing-services/ask'
import { drawingServiceOf } from '@/app/editor/drawing-services/services'

import MediaCredentialEditor from './MediaCredentialEditor.vue'

/** The key of a service that draws, asked for over the design by whatever needs it. */
const media = useMediaMessages()
const why = computed(() => {
  const request = drawingKeyRequest.value
  if (request?.reason === 'waiting') return media.value.keyThenDraws
  if (request?.reason !== 'refused') return undefined
  return media.value.keyRefused({ provider: drawingServiceOf(request.service).name })
})
</script>

<template>
  <MediaCredentialEditor
    v-if="drawingKeyRequest"
    :key="drawingKeyRequest.service"
    :service="drawingKeyRequest.service"
    :description="why"
    @done="drawingKeyRequest?.done()"
  />
</template>
