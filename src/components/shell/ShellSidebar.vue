<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import type { ShellSidebarProps } from '@/components/shell/sidebar'
import { useGlide } from '@/components/ui/motion/useGlide'
import Tip from '@/components/ui/overlay/Tip.vue'
import { glidePills } from '@/theme/motion/glide'
import { shellSidebar } from '@/theme/shell/sidebar'

const {
  workspace,
  groups,
  selected,
  account,
  label,
  collapsed = false,
  joined = false
} = defineProps<ShellSidebarProps>()
const emit = defineEmits<{ select: [id: string]; account: [] }>()
defineSlots<{ mark?: () => unknown; footer?: () => unknown }>()

const ui = computed(() => shellSidebar({ collapsed, joined }))
const nav = useTemplateRef<HTMLElement>('nav')
useGlide(nav, {
  items: '[data-shell-place]',
  active: '[aria-current="page"]',
  pillClass: glidePills.shellActive
})
useGlide(nav, { items: '[data-shell-place]', hover: true, pillClass: glidePills.shellHover })
</script>

<template>
  <div :class="ui.root()" data-test-id="shell-sidebar">
    <div :class="ui.workspace()">
      <span :class="ui.workspaceMark()" aria-hidden="true">
        <slot name="mark">{{ workspace.mark ?? workspace.name.slice(0, 1).toUpperCase() }}</slot>
      </span>
      <span :class="ui.workspaceText()">
        <span :class="ui.workspaceName()">{{ workspace.name }}</span>
        <span v-if="workspace.detail" :class="ui.workspaceDetail()">{{ workspace.detail }}</span>
      </span>
    </div>

    <nav ref="nav" :aria-label="label" :class="ui.nav()">
      <template v-for="group in groups" :key="group.id">
        <span v-if="group.label" :class="ui.group()">{{ group.label }}</span>
        <Tip
          v-for="item in group.items"
          :key="item.id"
          side="right"
          :label="item.label"
          :disabled="!collapsed"
        >
          <button
            type="button"
            :class="ui.item({ selected: item.id === selected })"
            :aria-current="item.id === selected ? 'page' : undefined"
            :data-shell-place="item.id"
            @click="emit('select', item.id)"
          >
            <component :is="item.icon" v-if="item.icon" :class="ui.itemIcon()" aria-hidden="true" />
            <span :class="ui.itemLabel()">{{ item.label }}</span>
            <span v-if="item.count !== undefined" :class="ui.itemCount()">{{ item.count }}</span>
          </button>
        </Tip>
      </template>
    </nav>

    <div :class="ui.footer()">
      <slot name="footer" />
      <Tip v-if="account" side="right" :label="account.name" :disabled="!collapsed">
        <button
          type="button"
          :class="ui.account()"
          data-test-id="shell-account"
          @click="emit('account')"
        >
          <img
            v-if="account.image"
            :src="account.image"
            alt=""
            :class="ui.avatar({ image: true })"
          />
          <span v-else :class="ui.avatar()" aria-hidden="true">{{ account.initials }}</span>
          <span :class="ui.accountText()">
            <span :class="ui.accountName()">{{ account.name }}</span>
            <span v-if="account.detail" :class="ui.accountDetail()">{{ account.detail }}</span>
          </span>
          <icon-hugeicons-arrow-right-01 :class="ui.accountArrow()" aria-hidden="true" />
        </button>
      </Tip>
    </div>
  </div>
</template>
