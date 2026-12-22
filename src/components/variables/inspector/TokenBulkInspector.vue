<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { cleanGroupPath } from '@/app/editor/tokens/groups'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import theme, { type InspectorLayout } from '@/theme/tokens/inspector'

/** What several tokens can have done to them at once, and where a new group is named. */
const { layout = 'side' } = defineProps<{ layout?: InspectorLayout }>()

const { variables: messages } = useI18n()
const { editedTogether, grouping, moveToGroup, duplicate, remove } = useTokensPanel()
const classes = useSlotClasses(
  () => tv(theme)({ layout }),
  () => undefined
)

const ids = computed(() => editedTogether.value ?? [])
const group = ref('')
function move() {
  const path = cleanGroupPath(group.value)
  if (path) moveToGroup(ids.value, path)
}

/** Asked for a new group, its name is what to type next. */
const groupField = useTemplateRef('groupField')
function focusGroupName() {
  if (grouping.value) groupField.value?.focus()
}
onMounted(focusGroupName)
watch(grouping, focusGroupName)
</script>

<template>
  <aside :class="classes.root" data-test-id="token-bulk-inspector">
    <section :class="classes.section">
      <h3 :class="classes.heading">{{ messages.selectedCount({ count: ids.length }) }}</h3>
    </section>
    <section :class="classes.section">
      <label :class="classes.field">
        <span :class="classes.label">{{ messages.moveToGroup }}</span>
        <div :class="classes.fieldRow">
          <AppInput
            ref="groupField"
            v-model="group"
            class="min-w-0 flex-1"
            size="sm"
            :placeholder="messages.groupName"
            data-test-id="variables-group-name"
            @enter="move"
          />
          <AppButton size="sm" variant="soft" :disabled="group.trim() === ''" @click="move">
            {{ messages.move }}
          </AppButton>
        </div>
      </label>
    </section>
    <section :class="classes.section">
      <AppButton class="self-start" size="sm" variant="ghost" @click="duplicate(ids)">
        <template #leading><icon-hugeicons-copy class="size-3.5" /></template>
        {{ messages.duplicate }}
      </AppButton>
      <AppButton
        class="self-start"
        size="sm"
        variant="ghost"
        color="error"
        data-test-id="variables-delete-selected"
        @click="remove(ids)"
      >
        <template #leading><icon-hugeicons-delete-02 class="size-3.5" /></template>
        {{ messages.deleteVariables }}
      </AppButton>
    </section>
  </aside>
</template>
