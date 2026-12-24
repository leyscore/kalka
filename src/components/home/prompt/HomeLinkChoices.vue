<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import IconCopy from '~icons/hugeicons/layers-01'
import IconSystem from '~icons/hugeicons/paint-board'
import IconInspire from '~icons/hugeicons/sparkles'

import { useI18n, vTestId } from '@kalka/vue'

import { linkProblem } from '@/components/home/start/link-problem'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { homeLink } from '@/theme/home/start'

/**
 * What a link pasted in Home's request can become: the page itself as layers, the design system
 * it is made with, or something else in its spirit, which the agent draws.
 */
const { open, url } = defineProps<{
  url: URL
  /** Opens the link as a new design, with its design system when asked. */
  open: (url: URL, as: 'copy' | 'system') => Promise<void>
}>()
const emit = defineEmits<{ inspire: [request: string] }>()

type LinkChoice = 'copy' | 'system' | 'inspire'

const { welcome } = useI18n()
const ui = homeLink()
const opening = ref<LinkChoice | null>(null)
const problem = ref<string | null>(null)

const choices = computed<{ id: LinkChoice; icon: Component; name: string; hint: string }[]>(() => {
  const w = welcome.value
  return [
    { id: 'copy', icon: IconCopy, name: w.linkCopy, hint: w.linkCopyHint },
    { id: 'system', icon: IconSystem, name: w.linkSystem, hint: w.linkSystemHint },
    { id: 'inspire', icon: IconInspire, name: w.linkInspire, hint: w.linkInspireHint }
  ]
})

async function choose(choice: LinkChoice): Promise<void> {
  if (choice === 'inspire') {
    emit('inspire', welcome.value.linkInspirePrompt({ url: url.href }))
    return
  }
  problem.value = null
  opening.value = choice
  try {
    await open(url, choice)
  } catch (failure) {
    problem.value =
      linkProblem(failure, welcome.value) ??
      (failure instanceof Error ? failure.message : String(failure))
  } finally {
    opening.value = null
  }
}

// The reason is about the link it was given; it goes as soon as the link changes.
watch(
  () => url.href,
  () => {
    problem.value = null
  }
)
</script>

<template>
  <section :class="ui.root()" :aria-label="welcome.linkAsk" data-test-id="home-link">
    <p :class="ui.ask()">
      <icon-hugeicons-link-01 :class="ui.askIcon()" aria-hidden="true" />
      <span :class="ui.host()">{{ url.host }}</span>
      <span :class="ui.question()">{{ welcome.linkAsk }}</span>
    </p>
    <div :class="ui.choices()">
      <button
        v-for="{ hint, icon, id, name } in choices"
        :key="id"
        type="button"
        v-test-id="`home-link-${id}`"
        :class="ui.choice()"
        :disabled="opening !== null"
        :aria-busy="opening === id"
        @click="choose(id)"
      >
        <icon-hugeicons-loading-03 v-if="opening === id" :class="ui.busy()" aria-hidden="true" />
        <component :is="icon" v-else :class="ui.icon()" aria-hidden="true" />
        <span :class="ui.name()">{{ name }}</span>
        <span :class="ui.hint()">{{ hint }}</span>
      </button>
    </div>
    <AppAlert v-if="problem" tone="error" :heading="problem" />
  </section>
</template>
