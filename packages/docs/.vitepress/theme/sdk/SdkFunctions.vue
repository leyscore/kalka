<script setup lang="ts">
import type { SdkFunctionGroup } from '#docs/sdk/component-meta'

defineProps<{ groups: SdkFunctionGroup[] }>()

const anchor = (title: string) => title.toLowerCase().replaceAll(/[^a-z]+/g, '-')
</script>

<template>
  <section v-for="{ title, functions } in groups" :key="title">
    <h2 :id="anchor(title)">{{ title }}</h2>
    <template v-for="{ name, description, takes, returns } in functions" :key="name">
      <h3 :id="name.toLowerCase()">{{ name }}</h3>
      <p>
        <code>{{ name }}({{ takes }})</code>
      </p>
      <p class="whitespace-pre-line">{{ description }}</p>
      <p v-if="returns.length > 1">
        Returns
        <template v-for="(field, index) in returns" :key="field">
          <template v-if="index > 0">, </template><code>{{ field }}</code>
        </template>
      </p>
      <p v-else-if="returns[0] !== 'void'">
        Returns <code>{{ returns[0] }}</code>
      </p>
    </template>
  </section>
</template>
