<script setup>
import { ref } from 'vue';

const mail = ref('');
const sent = ref(false);
</script>

<template>
  <form class="ask" @submit.prevent="sent = true">
    <label>Your address <input v-model="mail" type="email" name="email" required /></label>
    <p>We only write once</p>
    <textarea name="message" placeholder="Say hello"></textarea>
    <button type="submit">Send it</button>
  </form>
</template>
