<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed, useTemplateRef } from 'vue'
import IconDesktop from '~icons/hugeicons/monitor'
import IconPhone from '~icons/hugeicons/smartphone'
import IconTablet from '~icons/hugeicons/tablet-01'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  addBreakpoint,
  BREAKPOINT_PRESETS,
  type BreakpointPreset
} from '@/app/editor/breakpoints/actions'
import { useResponsiveScreens } from '@/components/editor/responsive-screens'
import { useMenuUI } from '@/components/ui/menu/menu'
import { useGlide } from '@/components/ui/motion/useGlide'
import Tip from '@/components/ui/overlay/Tip.vue'
import { canvasBreakpoints } from '@/theme/canvas-breakpoints'
import { glidePills } from '@/theme/motion/glide'

const store = useEditorStore()
const { panels } = useI18n()
const { primary, screens, selectedId } = useResponsiveScreens()

/** The devices a width reads as, narrowest first, each up to the width before the next. */
const DEVICES = [
  { kind: 'phone', below: 600, icon: IconPhone },
  { kind: 'tablet', below: 1024, icon: IconTablet },
  { kind: 'desktop', below: Infinity, icon: IconDesktop }
]
const buttons = computed(() =>
  screens.value.map(({ id, name, width }) => ({
    id,
    name,
    size: `${Math.round(width)}px`,
    shown: id === selectedId.value,
    device: DEVICES.find(({ below }) => width < below)
  }))
)

function show(id: string) {
  store.select([id])
  store.revealNodes([id])
}

/** The common widths narrower than the artboard that it has no screen for yet. */
const presets = computed(() => {
  const widest = primary.value?.width ?? 0
  const names = { tablet: panels.value.breakpointTablet, phone: panels.value.breakpointPhone }
  const made = new Set(screens.value.map(({ width }) => width))
  return BREAKPOINT_PRESETS.filter(({ width }) => width < widest && !made.has(width)).map(
    (preset) => ({
      ...preset,
      name: names[preset.key],
      icon: preset.key === 'phone' ? IconPhone : IconTablet
    })
  )
})

function add({ width, name }: BreakpointPreset & { name: string }) {
  if (primary.value) void addBreakpoint(store, primary.value.id, width, name)
}

// The chip of the screen on show slides to the next one, as the tools' pill does.
const root = useTemplateRef<HTMLElement>('root')
useGlide(root, {
  items: 'button[data-screen]',
  active: 'button[aria-pressed="true"]',
  pillClass: glidePills.segment
})
const styles = canvasBreakpoints()
const menuStyles = useMenuUI()
</script>

<template>
  <div
    v-if="primary"
    ref="root"
    data-test-id="canvas-breakpoints"
    role="group"
    :aria-label="panels.breakpoints"
    :class="styles.root()"
  >
    <Tip
      v-for="{ id, name, size, shown, device } in buttons"
      :key="id"
      side="bottom"
      :label="`${name} · ${size}`"
    >
      <button
        type="button"
        :aria-label="`${name}, ${size}`"
        :aria-pressed="shown"
        :data-active="shown || undefined"
        :data-screen="device?.kind"
        :class="styles.item()"
        @click="show(id)"
      >
        <component :is="device?.icon" :class="styles.icon()" />
      </button>
    </Tip>
    <template v-if="presets.length > 0">
      <div aria-hidden="true" :class="styles.divider()" />
      <DropdownMenuRoot>
        <DropdownMenuTrigger
          data-test-id="canvas-breakpoints-add"
          :aria-label="panels.breakpoints"
          :class="styles.item()"
        >
          <icon-hugeicons-plus :class="styles.icon()" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="center" :side-offset="6" :class="menuStyles.content">
            <DropdownMenuItem
              v-for="preset in presets"
              :key="preset.key"
              :data-preset="preset.key"
              :class="menuStyles.item"
              @select="add(preset)"
            >
              <component :is="preset.icon" class="size-3.5" />
              <span class="flex-1">{{ preset.name }}</span>
              <span class="text-muted tabular-nums">{{ preset.width }}px</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </template>
  </div>
</template>
