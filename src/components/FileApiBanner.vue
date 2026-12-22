<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { supportsFileSystemAccess } from '@/app/document/io/capability'
import ExternalLink from '@/components/links/ExternalLink.vue'
import AppBanner from '@/components/ui/feedback/AppBanner.vue'
import { IS_TAURI } from '@/constants'

/** Tells once that this browser cannot save back to a file on the disk, only download copies. */
const savesCopiesOnly = !IS_TAURI && !supportsFileSystemAccess()
const { common, files } = useI18n()
</script>

<template>
  <AppBanner v-if="savesCopiesOnly" storage-key="safari-banner-dismissed">
    {{ files.browserFileAPINotSupported }}
    <ExternalLink href="https://caniuse.com/native-filesystem-api" class="ml-1">
      {{ common.browserSupport }}
    </ExternalLink>
    <template #dismiss>{{ common.dismiss }}</template>
  </AppBanner>
</template>
