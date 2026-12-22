<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, useTemplateRef } from 'vue'

import type { MenuEntry } from '@kalka/vue'
import { shortcutPlatform, useShortcutsMessages } from '@kalka/vue'

import {
  buildShortcutCatalog,
  SHORTCUT_CATEGORIES,
  type ShortcutCategory,
  type ShortcutEntry
} from '@/app/shell/keyboard/catalog'
import { usedShortcuts } from '@/app/shell/keyboard/help'
import { readKeyLabels, shortcutKeys, type KeyLabels } from '@/app/shell/keyboard/keymap'
import { editorShortcutDefinitions } from '@/app/shell/keyboard/registry'
import { useAppMenu } from '@/app/shell/menu/app-menu'
import { useToolNames } from '@/components/Toolbar/tools'
import AppInput from '@/components/ui/input/AppInput.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppTabsList from '@/components/ui/tabs/AppTabsList.vue'
import AppTabsRoot from '@/components/ui/tabs/AppTabsRoot.vue'
import AppTabsTrigger from '@/components/ui/tabs/AppTabsTrigger.vue'
import { keycap, shortcutList } from '@/theme/keyboard-shortcuts'

import DrawnKeyboard from './DrawnKeyboard.vue'
import { useKeyPicking } from './useKeyPicking'

/**
 * What the editor really binds, by family: in its dialog and in Settings. A keyboard over the
 * list narrows it to the shortcuts that take the keys pressed or clicked.
 */
const messages = useShortcutsMessages()
const toolNames = useToolNames()
const { topMenus } = useAppMenu()
const query = ref('')
const { picked, toggle, clear } = useKeyPicking()
const ui = shortcutList()

const { entries } = buildShortcutCatalog(editorShortcutDefinitions(), shortcutPlatform())

const CATEGORY_LABELS = {
  tools: 'categoryTools',
  view: 'categoryView',
  zoom: 'categoryZoom',
  text: 'categoryText',
  shape: 'categoryShape',
  selection: 'categorySelection',
  edit: 'categoryEdit',
  transform: 'categoryTransform',
  arrange: 'categoryArrange',
  components: 'categoryComponents',
  file: 'categoryFile',
  ai: 'categoryAI'
} as const satisfies Record<ShortcutCategory, keyof typeof messages.value>

/** The tabs, each with the families it holds. */
const TABS = [
  { id: 'all', label: 'tabAll', categories: SHORTCUT_CATEGORIES },
  { id: 'tools', label: 'categoryTools', categories: ['tools'] },
  { id: 'view', label: 'categoryView', categories: ['view', 'zoom'] },
  { id: 'edit', label: 'categoryEdit', categories: ['selection', 'edit', 'transform'] },
  { id: 'arrange', label: 'categoryArrange', categories: ['arrange', 'components'] },
  { id: 'draw', label: 'tabTextShapes', categories: ['text', 'shape'] },
  { id: 'file', label: 'tabFileAI', categories: ['file', 'ai'] }
] as const satisfies readonly {
  id: string
  label: keyof typeof messages.value
  categories: readonly ShortcutCategory[]
}[]
const tab = ref<string>('all')
const shownCategories = computed<ReadonlySet<ShortcutCategory>>(
  () => new Set((TABS.find(({ id }) => id === tab.value) ?? TABS[0]).categories)
)

/** The menus' own labels, translated, by item id. */
const menuLabels = computed(() => {
  const labels = new Map<string, string>()
  const visit = (items: MenuEntry[]) => {
    for (const item of items) {
      if ('separator' in item) continue
      if (item.menuId && item.label) labels.set(item.menuId, item.label.replace(/…$/, ''))
      visit(item.sub ?? [])
    }
  }
  for (const group of topMenus.value) visit(group.items)
  return labels
})

function label(entry: ShortcutEntry): string {
  const { title } = entry
  if ('tool' in title) return toolNames.value(title.tool)
  if ('label' in title) return messages.value[title.label]
  return menuLabels.value.get(title.menu) ?? title.menu
}

const used = computed(() => new Set(usedShortcuts.value))
const isUsed = (entry: ShortcutEntry) => entry.ids.some((id) => used.value.has(id))

const typed = shallowRef<KeyLabels>(new Map())
onMounted(async () => {
  typed.value = await readKeyLabels()
})

/** The rows the tab and the words typed leave, before the keyboard narrows them. */
const listed = computed(() => {
  const search = query.value.trim().toLocaleLowerCase()
  return entries
    .filter(({ category }) => shownCategories.value.has(category))
    .map((entry) => ({
      entry,
      label: label(entry),
      family: messages.value[CATEGORY_LABELS[entry.category]],
      used: isUsed(entry),
      ways: shortcutKeys(entry, typed.value)
    }))
    .filter(
      (row) =>
        !search ||
        row.label.toLocaleLowerCase().includes(search) ||
        row.family.toLocaleLowerCase().includes(search)
    )
})
type Row = (typeof listed.value)[number]

/** The ways to press a row's shortcut that take every picked key. */
function matchingWays(row: Row): Set<string>[] {
  return row.ways.filter((way) => [...picked.value].every((key) => way.has(key)))
}
const keysOf = (ways: Set<string>[]) => new Set(ways.flatMap((way) => [...way]))

const shown = computed(() =>
  picked.value.size ? listed.value.filter((row) => matchingWays(row).length) : listed.value
)
const bound = computed(() => keysOf(listed.value.flatMap((row) => row.ways)))
const near = computed(() => keysOf(picked.value.size ? shown.value.flatMap(matchingWays) : []))

const sections = computed(() =>
  SHORTCUT_CATEGORIES.flatMap((category) => {
    const rows = shown.value.filter(({ entry }) => entry.category === category)
    return rows.length ? [{ category, label: rows[0].family, rows }] : []
  })
)

const filter = useTemplateRef<{ focus: () => void }>('filter')

defineExpose({ focusFilter: () => filter.value?.focus() })
</script>

<template>
  <div :class="ui.root()">
    <DrawnKeyboard
      :picked="picked"
      :bound="bound"
      :near="near"
      :typed="typed"
      :count="shown.length"
      @toggle="toggle"
      @clear="clear"
    />
    <div :class="ui.bar()">
      <AppTabsRoot v-model="tab" :class="ui.tabs()">
        <AppTabsList :label="messages.families" :class="ui.tabList()">
          <AppTabsTrigger
            v-for="{ id, label: name } in TABS"
            :key="id"
            :value="id"
            :class="ui.tab()"
          >
            {{ messages[name] }}
          </AppTabsTrigger>
        </AppTabsList>
      </AppTabsRoot>
      <div :class="ui.filter()">
        <AppInput
          ref="filter"
          v-model="query"
          type="search"
          size="md"
          :class="ui.field()"
          :placeholder="messages.filter"
          :aria-label="messages.filter"
        />
      </div>
    </div>
    <p v-if="sections.length === 0" :class="ui.empty()">{{ messages.noMatches }}</p>
    <section
      v-for="section in sections"
      :key="section.category"
      :aria-label="section.label"
      :class="ui.section()"
    >
      <h3 :class="ui.title()">
        {{ section.label }}<span :class="ui.count()">{{ section.rows.length }}</span>
      </h3>
      <ul :class="ui.rows()">
        <li
          v-for="row in section.rows"
          :key="row.entry.ids[0]"
          :data-used="row.used ? '' : undefined"
          :class="ui.row()"
        >
          <span :class="ui.name()">
            {{ row.label }}
            <Tip v-if="row.used" :label="messages.used">
              <icon-hugeicons-tick-02 role="img" :aria-label="messages.used" :class="ui.used()" />
            </Tip>
          </span>
          <span :class="ui.ways()">
            <template v-for="(caps, way) in row.entry.keys" :key="way">
              <span v-if="way > 0">{{ messages.or }}</span>
              <kbd :class="ui.way()">
                <kbd v-for="(cap, index) in caps" :key="index" :class="keycap">{{ cap }}</kbd>
              </kbd>
            </template>
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
