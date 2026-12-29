<script setup lang="ts">
import { computed, ref } from 'vue';
import { team } from '../../data/team';
import PersonCard from './PersonCard.vue';
import logo from '../../assets/harbor.svg';

const props = withDefaults(defineProps<{ title: string; intro?: string }>(), { intro: 'No words yet' });
const open = ref(true);
const label = ref('More of them');
const tabs = ref([{ id: 'a', label: 'All' }, { id: 'b', label: "Today's" }]);
const count = computed(() => team.length);
</script>

<template>
  <section class="team" :class="{ open }">
    <!-- <h1>Not there</h1> -->
    <h2 class="title">{{ title }}</h2>
    <p>{{ props.intro }}</p>
    <p v-if="open">There are {{ count }} of <b>them</b>, a &lt; b</p>
    <p v-else>Nobody</p>
    <ul>
      <li v-for="t in tabs" :key="t.id" :class="['tab', open ? 'on' : 'off']">{{ t.label }}</li>
    </ul>
    <person-card v-for="(p, i) of team" :key="i" :name="p.name" :role="p.role" class="card">
      <template #note>Note of {{ p.name }}</template>
      Works in <em>orbit</em>
    </person-card>
    <PersonCard name="Alone" :role="'Pilot'" />
    <template v-if="open">
      <h3>First of two</h3>
      <h4 style="color: teal">Second of two</h4>
    </template>
    <button type="button" @click="open = !open">{{ label }}</button>
    <img :src="logo.src" alt="The logo" width="40" />
    <a href="/vue" :title="'To Vue'">A link of Vue</a>
    <slot name="end">Nothing at the end</slot>
    <slot />
  </section>
</template>

<style scoped>
.team {
  padding: 16px;
}
.title {
  color: seagreen;
}
.title:hover {
  color: gold;
}
</style>
