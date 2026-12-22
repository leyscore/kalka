<script setup lang="ts">
import { computed } from 'vue'

import { shortcutPlatform, useShortcutsMessages } from '@kalka/vue'

import { keyboardRows, keyLabel, type KeyLabels } from '@/app/shell/keyboard/keymap'
import AppButton from '@/components/ui/button/AppButton.vue'
import { drawnKeyboard, keycap } from '@/theme/keyboard-shortcuts'

/** A keyboard whose keys pick the shortcuts that take them, with what is picked under it. */
const { picked, bound, near, typed, count } = defineProps<{
  picked: ReadonlySet<string>
  /** Keys in at least one shortcut of the list. */
  bound: ReadonlySet<string>
  /** Keys in a shortcut that also takes the picked ones. */
  near: ReadonlySet<string>
  typed: KeyLabels
  /** How many shortcuts the picked keys leave. */
  count: number
}>()

const emit = defineEmits<{ toggle: [key: string]; clear: [] }>()

const messages = useShortcutsMessages()
const mac = shortcutPlatform() === 'mac'
const ui = drawnKeyboard()

/** A modifier shows its sign over its name on a Mac, where shortcuts are written with signs. */
const MAC_MODIFIERS: Readonly<Partial<Record<string, [string, string]>>> = {
  Control: ['⌃', 'Ctrl'],
  Alt: ['⌥', 'Option'],
  Shift: ['⇧', 'Shift'],
  Meta: ['⌘', 'Cmd']
}

function nameOf(id: string): string {
  if (id === 'Space') return messages.value.space
  const modifier = MAC_MODIFIERS[id]?.[1]
  if (!modifier) return keyLabel(id, typed)
  return id === 'Alt' && !mac ? 'Alt' : modifier
}

function lookOf(id: string): 'picked' | 'near' | 'bound' | 'free' {
  if (picked.has(id)) return 'picked'
  if (near.has(id)) return 'near'
  return bound.has(id) ? 'bound' : 'free'
}

const rows = computed(() =>
  keyboardRows().map((row) =>
    row.map((key) => ({
      ...key,
      look: lookOf(key.id),
      name: nameOf(key.id),
      glyph: mac ? MAC_MODIFIERS[key.id]?.[0] : undefined
    }))
  )
)
</script>

<template>
  <div :class="ui.root()" data-test-id="drawn-keyboard">
    <div role="group" :aria-label="messages.keyboard" :class="ui.rows()">
      <div v-for="(row, line) in rows" :key="line" :class="ui.row()">
        <button
          v-for="(key, place) in row"
          :key="place"
          type="button"
          :class="ui.key({ look: key.look })"
          :style="{ '--key-width': key.width }"
          :aria-pressed="key.look === 'picked'"
          :disabled="key.look === 'free'"
          :data-key="key.id"
          @click="emit('toggle', key.id)"
        >
          <span v-if="key.glyph" aria-hidden="true" :class="ui.glyph()">{{ key.glyph }}</span>
          {{ key.name }}
        </button>
      </div>
    </div>
    <div :class="ui.foot()">
      <span v-if="picked.size" :class="ui.picked()">
        <kbd v-for="id in picked" :key="id" :class="keycap">{{ nameOf(id) }}</kbd>
      </span>
      <span role="status">
        {{ picked.size ? messages.showing(count) : messages.pressKey }}
      </span>
      <AppButton
        v-if="picked.size"
        size="sm"
        variant="ghost"
        color="neutral"
        :class="ui.clear()"
        @click="emit('clear')"
      >
        {{ messages.clearKeys }}
      </AppButton>
    </div>
  </div>
</template>
