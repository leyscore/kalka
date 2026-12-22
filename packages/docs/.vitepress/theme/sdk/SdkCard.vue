<script setup lang="ts">
const { title, to, description } = defineProps<{
  title: string
  to: string
  description?: string
}>()
</script>

<template>
  <a class="card" :href="to">
    <strong>{{ title }}</strong>
    <p v-if="description">{{ description }}</p>
  </a>
</template>

<style scoped>
.card {
  display: block;
  padding: 16px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  background: color-mix(in srgb, var(--vp-c-bg-soft) 72%, transparent);
  text-decoration: none;
  transition: 0.2s ease;
  transition-property: border-color, background-color, transform;

  &:hover {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-bg-soft);
    transform: translateY(-1px);
  }

  strong {
    display: block;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--vp-c-text-1);
  }

  p {
    margin: 8px 0 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--vp-c-text-2);
  }
}
</style>
