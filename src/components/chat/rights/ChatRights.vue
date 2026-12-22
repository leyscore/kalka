<script setup lang="ts">
import { DropdownMenuItem as MenuItem, DropdownMenuSeparator as MenuSeparator } from 'reka-ui'
import IconWeb from '~icons/hugeicons/internet'
import IconWebOff from '~icons/hugeicons/wifi-off-01'

import { useAIMessages } from '@kalka/vue'

import { agentAccess, webAccess } from '@/app/ai/chat/preferences'
import { designProviderID } from '@/app/ai/models'
import { openSettings } from '@/app/settings/open'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import { slotClasses } from '@/components/ui/styles'
import { chatRightsTheme } from '@/theme/chat/rights'

import { useRightChoices } from './choices'
import RightsMenu from './RightsMenu.vue'

/** What the agent does without asking and whether it goes online, next to who answers. */
const t = useAIMessages()
const classes = slotClasses(chatRightsTheme())
const menu = useMenuUI()
const row = menuItem({ justify: 'start', class: classes.more })
const { access, web } = useRightChoices()
</script>

<template>
  <div :class="classes.root">
    <RightsMenu
      v-model="agentAccess"
      name="access"
      :choices="access"
      :heading="t.accessHeading"
      :restricted="agentAccess === 'read'"
    >
      <MenuSeparator :class="menu.separator" />
      <MenuItem data-test-id="chat-agent-settings" :class="row" @select="openSettings('agent')">
        <icon-hugeicons-settings-01 :class="classes.moreIcon" aria-hidden="true" />
        {{ t.chatAllSettings }}
      </MenuItem>
    </RightsMenu>
    <!-- Gemini CLI searches the web without asking and offers no way to stop it. -->
    <RightsMenu
      v-if="designProviderID !== 'acp:gemini-cli'"
      v-model="webAccess"
      name="web"
      :choices="web"
      :heading="t.webHeading"
      :icon="webAccess === 'off' ? IconWebOff : IconWeb"
      :restricted="webAccess === 'off'"
    />
  </div>
</template>
