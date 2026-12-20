<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { parseColor } from '@kalka/scene-graph/color'
import { useCommonMessages, useVariableMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  createFirstTheme,
  createTheme,
  mirrorLightness,
  STARTER_THEME_COLORS,
  themeCollections,
  themeColors,
  type ThemeColor
} from '@/app/editor/themes'
import { toast } from '@/app/shell/ui'
import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialog } from '@/components/ui/dialog'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

const open = defineModel<boolean>('open', { default: false })

const store = useEditorStore()
const variables = useVariableMessages()
const common = useCommonMessages()

/** The collections a theme can join, read when the dialog opens. */
const collections = ref(themeCollections(store))
const collectionId = ref('')
const name = ref('')
const colors = ref<ThemeColor[]>([])
/** A document with no theme yet starts one from named colors, which the person can rename. */
const firstTheme = computed(() => collections.value.length === 0)

function starterColors(): ThemeColor[] {
  return STARTER_THEME_COLORS.map(({ name: colorName, hex }) => ({
    name: colorName,
    color: parseColor(hex)
  }))
}

/** The colors of the chosen collection as the file shows them now. */
function currentColors(): ThemeColor[] {
  const collection = collections.value.find((item) => item.id === collectionId.value)
  if (!collection) return starterColors()
  return themeColors(store, collection, store.graph.getActiveModeId(collection.id))
}

function reset() {
  colors.value = currentColors()
}

watch(open, (isOpen) => {
  if (!isOpen) return
  collections.value = themeCollections(store)
  collectionId.value = collections.value[0]?.id ?? ''
  const count = collections.value[0]?.modes.length ?? 0
  name.value = firstTheme.value
    ? variables.value.themeLight
    : variables.value.themeNumbered({ number: String(count + 1) })
  reset()
})
watch(collectionId, () => {
  if (open.value) reset()
})

const collectionOptions = computed(() =>
  collections.value.map((collection) => ({ value: collection.id, label: collection.name }))
)

function makeDark() {
  colors.value = colors.value.map((entry) => ({ ...entry, color: mirrorLightness(entry.color) }))
}

function addColor() {
  colors.value = [...colors.value, { name: '', color: parseColor('#888888') }]
}

function removeColor(index: number) {
  colors.value = colors.value.filter((_, at) => at !== index)
}

const canCreate = computed(
  () =>
    name.value.trim().length > 0 &&
    colors.value.length > 0 &&
    (!firstTheme.value || colors.value.every((entry) => entry.name.trim().length > 0))
)

function create() {
  if (!canCreate.value) return
  const themeName = name.value.trim()
  if (firstTheme.value) createFirstTheme(store, themeName, variables.value.themeDark, colors.value)
  else if (!createTheme(store, collectionId.value, themeName, colors.value)) return
  toast.info(variables.value.themeCreated({ name: themeName }))
  open.value = false
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    size="sm"
    :heading="variables.createTheme"
    :description="
      firstTheme ? variables.createFirstThemeDescription : variables.createThemeDescription
    "
    :close-label="common.close"
    :ui="{ footer: 'justify-between' }"
    data-test-id="create-theme-dialog"
  >
    <form class="flex flex-col gap-3 text-xs" @submit.prevent="create">
      <div class="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-2">
        <label for="theme-name" class="text-muted">{{ variables.themeName }}</label>
        <AppInput id="theme-name" v-model="name" size="sm" data-test-id="theme-name" autofocus />
        <template v-if="collectionOptions.length > 1">
          <span class="text-muted">{{ variables.collection }}</span>
          <AppSelect
            v-model="collectionId"
            :options="collectionOptions"
            :label="variables.collection"
          />
        </template>
      </div>

      <div class="flex items-center justify-between">
        <span class="font-medium text-surface">{{ variables.themeColors }}</span>
        <div class="flex gap-1">
          <AppButton color="neutral" variant="ghost" size="sm" type="button" @click="reset">
            {{ variables.themeStartOver }}
          </AppButton>
          <AppButton
            color="neutral"
            variant="soft"
            size="sm"
            type="button"
            data-test-id="theme-make-dark"
            @click="makeDark"
          >
            <icon-hugeicons-moon-02 class="mr-1 size-3.5" aria-hidden="true" />
            {{ variables.themeMakeDark }}
          </AppButton>
        </div>
      </div>

      <ul class="flex max-h-72 flex-col gap-1.5 overflow-y-auto" data-test-id="theme-colors">
        <li
          v-for="(entry, index) in colors"
          :key="entry.variableId ?? `new-${index}`"
          class="grid grid-cols-[minmax(0,1fr)_9rem_auto] items-center gap-2"
        >
          <AppInput
            v-if="firstTheme"
            v-model="entry.name"
            size="sm"
            :aria-label="variables.themeColorName"
          />
          <span v-else class="truncate text-surface">{{ entry.name }}</span>
          <ColorInput :color="entry.color" editable @update="entry.color = $event" />
          <IconButton
            v-if="firstTheme && colors.length > 1"
            :label="variables.removeThemeColor"
            @click="removeColor(index)"
          >
            <icon-hugeicons-minus class="size-3.5" />
          </IconButton>
          <span v-else class="size-6" />
        </li>
      </ul>
      <AppButton
        v-if="firstTheme"
        color="neutral"
        variant="ghost"
        size="sm"
        type="button"
        class="self-start"
        @click="addColor"
      >
        <icon-hugeicons-plus class="mr-1 size-3.5" aria-hidden="true" />
        {{ variables.addThemeColor }}
      </AppButton>
    </form>

    <template #footer>
      <span class="text-[11px] text-muted">
        {{ firstTheme ? variables.firstThemeNote : '' }}
      </span>
      <div class="flex gap-2">
        <AppButton color="neutral" variant="ghost" @click="open = false">
          {{ common.cancel }}
        </AppButton>
        <AppButton
          color="primary"
          variant="solid"
          :disabled="!canCreate"
          data-test-id="theme-confirm"
          @click="create"
        >
          {{ variables.createThemeAction }}
        </AppButton>
      </div>
    </template>
  </AppDialog>
</template>
