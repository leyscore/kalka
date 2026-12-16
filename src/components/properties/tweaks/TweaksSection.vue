<script setup lang="ts">
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import {
  TWEAK_CONTROL_TYPES,
  TWEAK_FONTS,
  TWEAK_RANGES,
  tweakSwatchColor,
  type Color,
  type TweakKind
} from '@kalka/scene-graph'
import { useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import TweakChoice from './TweakChoice.vue'
import TweakPresets from './TweakPresets.vue'
import TweakSlider from './TweakSlider.vue'
import TweakSwatches from './TweakSwatches.vue'
import TweakToggle from './TweakToggle.vue'
import { useTweakLabels } from './useTweakLabels'

/**
 * Live tweaks for the selected artboard: sliders that restyle the whole screen through its
 * variables, presets that save their positions, and the button that creates them.
 */
const { artboardId } = defineProps<{ artboardId: string }>()

const store = useEditorStore()
const { messages, kinds, names } = useTweakLabels()
const menuCls = useMenuUI({ content: 'min-w-56' })
const itemCls = menuItem({ justify: 'start', class: 'relative pl-7' })

const tweaks = useSceneComputed(() => store.getTweaks(artboardId))
const controls = computed(() => tweaks.value?.controls ?? [])
const visible = computed(() => controls.value.filter((control) => !control.hidden))
/** Set when Create found nothing to tweak, until the selection changes. */
const nothing = ref(false)
watch(
  () => artboardId,
  () => (nothing.value = false)
)

function create() {
  nothing.value = !store.createTweaks(artboardId, names.value)
}

/** The design's own main accent, which the swatches start from. */
const accentAnchor = computed<Color | undefined>(() => {
  const color = controls.value.find((control) => control.kind === 'color')
  if (color?.anchor) return color.anchor
  const base = controls.value.find((control) => control.kind === 'accent')?.targets[0]?.base
  return typeof base === 'object' ? base : undefined
})
/** The accent as the swatches set it, which the accent slider's track turns through. */
const accentBase = computed<Color | undefined>(() => {
  const swatch = controls.value.find((control) => control.kind === 'color')?.value ?? 0
  return tweakSwatchColor(swatch, accentAnchor.value) ?? accentAnchor.value
})

/** The font pairings, each named by its families and drawn in its headings' font. */
const fontOptions = computed(() => [
  { name: messages.value.tweakOriginal },
  ...TWEAK_FONTS.map((font) => ({
    name: font.headings === font.text ? font.headings : `${font.headings} + ${font.text}`,
    font: font.headings
  }))
])

// One drag is one undo step, and the canvas treats it as an interactive edit while it lasts.
let gesture = 0
let endInteraction: (() => void) | undefined
function update(kind: TweakKind, value: number) {
  endInteraction ??= store.beginInteractiveEdit()
  store.setTweakValue(artboardId, kind, value, `tweak:${artboardId}:${kind}:${gesture}`)
}
function commit() {
  gesture++
  endInteraction?.()
  endInteraction = undefined
}
onBeforeUnmount(commit)

/** A pick is one step: one undo entry, no drag to wait for. */
function pick(kind: TweakKind, value: number) {
  commit()
  store.setTweakValue(artboardId, kind, value)
}

function reset(kind: TweakKind) {
  commit()
  store.setTweakValue(artboardId, kind, TWEAK_RANGES[kind].neutral)
}

/** The preset the visible sliders match now. */
const activePreset = computed(
  () =>
    tweaks.value?.presets.find((preset) =>
      visible.value.every(
        (control) =>
          (preset.values[control.kind] ?? TWEAK_RANGES[control.kind].neutral) === control.value
      )
    )?.id
)
const changed = computed(() =>
  visible.value.some((control) => control.value !== TWEAK_RANGES[control.kind].neutral)
)
</script>

<template>
  <PanelSection :label="messages.tweaks" data-test-id="tweaks-section">
    <template v-if="tweaks" #actions>
      <DropdownMenuRoot :modal="false">
        <DropdownMenuTrigger as-child>
          <IconButton size="xs" :label="messages.tweaksMore" data-test-id="tweaks-menu">
            <icon-hugeicons-more-horizontal class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menuCls.content">
            <DropdownMenuItem
              :class="itemCls"
              :disabled="!changed"
              @select="store.resetTweaks(artboardId)"
            >
              {{ messages.tweaksResetAll }}
            </DropdownMenuItem>
            <DropdownMenuItem :class="itemCls" @select="create">
              {{ messages.tweaksRefresh }}
            </DropdownMenuItem>
            <DropdownMenuSeparator :class="menuCls.separator" />
            <DropdownMenuLabel :class="menuCls.label">{{
              messages.tweaksChoose
            }}</DropdownMenuLabel>
            <DropdownMenuCheckboxItem
              v-for="control in controls"
              :key="control.kind"
              :model-value="!control.hidden"
              :class="itemCls"
              @select.prevent
              @update:model-value="store.setTweakHidden(artboardId, control.kind, $event !== true)"
            >
              <DropdownMenuItemIndicator class="absolute left-2">
                <icon-hugeicons-check class="size-3.5" />
              </DropdownMenuItemIndicator>
              {{ kinds[control.kind] }}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator :class="menuCls.separator" />
            <DropdownMenuItem :class="itemCls" @select="store.removeTweaks(artboardId)">
              {{ messages.tweaksRemove }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </template>

    <div v-if="tweaks" class="flex flex-col gap-1 pt-1">
      <template v-for="control in visible" :key="control.kind">
        <TweakSwatches
          v-if="TWEAK_CONTROL_TYPES[control.kind] === 'swatches'"
          :label="kinds[control.kind]"
          :original-label="messages.tweakOriginal"
          :model-value="control.value"
          :anchor="accentAnchor"
          @update:model-value="pick(control.kind, $event)"
        />
        <TweakToggle
          v-else-if="TWEAK_CONTROL_TYPES[control.kind] === 'toggle'"
          :kind="control.kind"
          :label="kinds[control.kind]"
          :model-value="control.value"
          @update:model-value="pick(control.kind, $event)"
        />
        <TweakChoice
          v-else-if="TWEAK_CONTROL_TYPES[control.kind] === 'choice'"
          :kind="control.kind"
          :label="kinds[control.kind]"
          :options="fontOptions"
          :model-value="control.value"
          @update:model-value="pick(control.kind, $event)"
        />
        <TweakSlider
          v-else
          :kind="control.kind"
          :label="kinds[control.kind]"
          :hint="messages.tweakResetHint"
          :model-value="control.value"
          :accent="control.kind === 'accent' ? accentBase : undefined"
          @update:model-value="update(control.kind, $event)"
          @commit="commit"
          @reset="reset(control.kind)"
        />
      </template>
      <TweakPresets
        :presets="tweaks.presets"
        :active-id="activePreset"
        @apply="store.applyTweakPreset(artboardId, $event)"
        @save="store.saveTweakPreset(artboardId, $event)"
        @rename="(id, name) => store.renameTweakPreset(artboardId, id, name)"
        @share="(id, shared) => store.setTweakPresetShared(artboardId, id, shared)"
        @remove="store.deleteTweakPreset(artboardId, $event)"
      />
    </div>
    <!-- One quiet button until the screen has tweaks; its tip says what they do. -->
    <p v-else-if="nothing" class="pt-1 text-[11px] leading-4 text-muted">
      {{ messages.tweaksNothing }}
    </p>
    <Tip v-else :label="messages.tweaksIntro">
      <AppButton size="xs" variant="soft" class="mt-1 w-full" @click="create">
        <icon-hugeicons-sliders-horizontal class="size-3.5" />
        {{ messages.tweaksCreate }}
      </AppButton>
    </Tip>
  </PanelSection>
</template>
