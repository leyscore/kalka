<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, onMounted, reactive } from 'vue'

import { useI18n, useRetainedPopup } from '@kalka/vue'

import { isTauri } from '@/app/tauri/env'
import AppButton from '@/components/ui/button/AppButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import Tip from '@/components/ui/overlay/Tip.vue'

import FontProviders from './FontProviders.vue'
import SettingLine from './SettingLine.vue'
import { useFontSettings } from './use'

/** Fonts are only kept on disk by the desktop app, so a browser has no cache to manage. */
const keepsFonts = isTauri()
const card = 'rounded-lg border border-hairline bg-group p-2.5'
const quiet = { type: 'button', color: 'neutral', variant: 'soft', size: 'xs' } as const
const strong = { ...quiet, color: 'primary', variant: 'solid' } as const

const { fonts, common } = useI18n()
const { content } = usePopoverUI({ content: 'isolate z-[51] w-80 p-3' })
const { open, portalActive } = useRetainedPopup()
const settings = reactive(useFontSettings())
const busy = computed(() => settings.busyAction !== null)

/** The state of things, one line each. */
const facts = computed(() => {
  const { downloadedCache, localFonts, onlineFonts } = fonts.value
  const { disabled, enabled, lastUpdated } = common.value
  const lines: [string, string][] = [
    [localFonts, settings.accessStateLabel],
    [onlineFonts, settings.onlineFontsEnabled ? enabled : disabled]
  ]
  if (keepsFonts)
    lines.push(
      [downloadedCache, `${settings.cacheCount} fonts · ${settings.cacheSize}`],
      [lastUpdated, settings.cacheUpdatedLabel]
    )
  return lines
})

function onOpenChange(next: boolean) {
  open.value = next
  if (next) void settings.refreshSummary()
}

onMounted(() => void settings.refreshSummary())
</script>

<template>
  <PopoverRoot :open="open" @update:open="onOpenChange">
    <Tip :label="fonts.settingsTitle" :disabled="open">
      <PopoverTrigger
        data-test-id="font-settings-trigger"
        class="shrink-0"
        :aria-label="fonts.settingsTitle"
      >
        <icon-hugeicons-settings-01 class="size-3.5" />
      </PopoverTrigger>
    </Tip>

    <PopoverPortal v-if="portalActive">
      <PopoverContent
        data-test-id="font-settings-panel"
        side="left"
        align="start"
        avoid-collisions
        :side-offset="8"
        :collision-padding="16"
        :class="content"
      >
        <div class="flex flex-col gap-3">
          <header class="flex items-start gap-2">
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded bg-input text-muted"
            >
              <icon-hugeicons-type class="size-4" />
            </span>
            <div>
              <h3 class="text-[11px] font-semibold text-surface">{{ fonts.settingsTitle }}</h3>
              <p class="mt-0.5 text-[10px] leading-relaxed text-muted">
                {{
                  keepsFonts ? fonts.settingsDesktopDescription : fonts.settingsBrowserDescription
                }}
              </p>
            </div>
          </header>

          <dl
            class="grid gap-1.5 text-[11px] *:flex *:justify-between *:gap-3 *:text-muted [&_dd]:text-surface"
            :class="card"
          >
            <div v-for="[label, value] in facts" :key="label">
              <dt>{{ label }}</dt>
              <dd>{{ value }}</dd>
            </div>
          </dl>

          <div class="space-y-1.5">
            <SettingLine
              :class="card"
              :label="fonts.systemFontAccess"
              :description="
                settings.accessState === 'granted'
                  ? fonts.systemFontsAvailable
                  : fonts.allowBrowserFontAccess
              "
            >
              <AppButton
                v-bind="quiet"
                data-test-id="font-settings-request-access"
                :disabled="busy || !settings.canRequestLocalFonts"
                @click="settings.requestAccess"
              >
                {{ settings.busyAction === 'access' ? common.requesting : common.allow }}
              </AppButton>
            </SettingLine>

            <div class="grid gap-2" :class="card">
              <SettingLine
                :label="fonts.onlineFontProviders"
                :description="fonts.downloadMissingWebFonts"
              >
                <AppButton
                  v-bind="quiet"
                  data-test-id="font-settings-toggle-online-fonts"
                  :disabled="busy"
                  @click="settings.setOnlineFontsEnabled(!settings.onlineFontsEnabled)"
                >
                  {{ settings.onlineFontsEnabled ? common.disable : common.enable }}
                </AppButton>
              </SettingLine>
              <FontProviders
                :enabled="settings.fontProviderSettings"
                :disabled="busy || !settings.onlineFontsEnabled"
                @toggle="settings.setFontProviderEnabled"
              />
            </div>

            <SettingLine
              v-if="keepsFonts"
              :class="card"
              :label="fonts.fallbackPacks"
              :description="fonts.downloadFallbackPacksDescription"
            >
              <AppButton
                v-bind="strong"
                data-test-id="font-settings-download-fallbacks"
                :disabled="busy"
                @click="settings.downloadFallbacks"
              >
                {{ settings.busyAction === 'download' ? common.downloading : common.download }}
              </AppButton>
            </SettingLine>
          </div>

          <div v-if="keepsFonts" class="grid grid-cols-2 gap-1.5">
            <AppButton
              v-bind="quiet"
              data-test-id="font-settings-refresh-cache"
              :disabled="busy"
              @click="settings.refreshSummary"
            >
              {{ common.refresh }}
            </AppButton>
            <AppButton
              v-bind="quiet"
              data-test-id="font-settings-clear-cache"
              :disabled="busy || settings.cacheCount === 0"
              @click="settings.clearCache"
            >
              {{ fonts.clearCache }}
            </AppButton>
          </div>

          <p
            v-if="settings.status"
            class="rounded bg-input px-2 py-1.5 text-[10px] leading-relaxed text-muted"
          >
            {{ settings.status }}
          </p>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
