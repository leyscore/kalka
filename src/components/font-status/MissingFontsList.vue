<script setup lang="ts">
import { useI18n } from '@kalka/vue'

/** The names of missing fonts, each in its own face, scrolling past a few rows. */
const { families } = defineProps<{ families: readonly string[] }>()
const { fonts } = useI18n()
</script>

<template>
  <div>
    <ul
      tabindex="0"
      :aria-label="
        families.length === 1
          ? fonts.missingFontTitle
          : fonts.missingFontsTitle({ count: families.length })
      "
      class="flex max-h-40 min-w-0 flex-wrap gap-1.5 overflow-y-auto overscroll-contain"
    >
      <li
        v-for="family in families"
        :key="family"
        class="max-w-full truncate rounded-md bg-input px-2 py-0.5 text-[13px] whitespace-nowrap"
        :style="{ fontFamily: `'${family}', var(--font-sans)` }"
      >
        {{ family }}
      </li>
    </ul>
  </div>
</template>
