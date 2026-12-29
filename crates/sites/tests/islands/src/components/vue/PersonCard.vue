<template>
  <article class="person">
    <h3>{{ name }}</h3>
    <p>{{ role }}</p>
    <small v-if="$slots.note"><slot name="note" /></small>
    <div><slot>Nothing more</slot></div>
  </article>
</template>

<script>
export default {
  props: { name: String, role: { type: String, default: 'Someone' } },
};
</script>

<style>
.person { border: 1px solid #ccc }
</style>
