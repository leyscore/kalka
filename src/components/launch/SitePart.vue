<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import type { LaunchReadiness } from '@kalka/core/io/formats/site'
import { siteOrigin } from '@kalka/scene-graph'
import { useI18n, useLaunchMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { pickForLaunch } from '@/app/editor/launch/dialog'
import { siteLanguages } from '@/app/editor/launch/languages'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { launchPartTheme } from '@/theme/launch'

import BrowserWindow from './BrowserWindow.vue'
import LaunchField from './LaunchField.vue'
import PickedLayer from './PickedLayer.vue'

/** What the site says of itself on all of its pages. */
const { icon, readiness } = defineProps<{ readiness: LaunchReadiness; icon?: string }>()
const store = useEditorStore()
const messages = useLaunchMessages()
const { locale } = useI18n()
const ui = launchPartTheme()

// A list can't hold an empty value.
const UNSET = 'unset'
const site = computed(() => readiness.site)
/** What is being typed, which the previews follow before the document does. */
const name = ref('')
const address = ref('')
watch(
  site,
  (details) => {
    name.value = details.name ?? ''
    address.value = details.address ?? ''
  },
  { immediate: true }
)

const isAddressWrong = computed(() => address.value.trim() !== '' && !siteOrigin(address.value))
const languages = computed(() => [
  { value: UNSET, label: messages.value.languageUnset },
  ...siteLanguages(locale.value, site.value.language)
])
const iconName = computed(() =>
  site.value.icon ? (store.graph.getNode(site.value.icon)?.name ?? '') : undefined
)
const home = computed(() => readiness.pages.find(({ route }) => route === '/'))
</script>

<template>
  <div :class="ui.site()" data-slot="launch-site">
    <BrowserWindow
      v-model:address="address"
      :page-title="home?.title ?? name"
      :icon="icon"
      :hint="isAddressWrong ? messages.addressInvalid : undefined"
      @change="store.setSiteDetails({ address })"
    />
    <div :class="ui.fields()">
      <LaunchField v-slot="{ id }" :label="messages.siteName">
        <AppInput
          :id="id"
          v-model="name"
          size="sm"
          data-property="launch-site-name"
          @change="store.setSiteDetails({ name })"
        />
      </LaunchField>
      <div :class="ui.field()">
        <span :class="ui.label()">{{ messages.language }}</span>
        <AppSelect
          :label="messages.language"
          :options="languages"
          :model-value="site.language ?? UNSET"
          data-property="launch-site-language"
          @update:model-value="store.setSiteDetails({ language: $event === UNSET ? '' : $event })"
        />
      </div>
      <PickedLayer
        :label="messages.icon"
        :name="iconName"
        data-property="launch-icon"
        @pick="pickForLaunch({ use: 'icon' })"
        @remove="store.setSiteDetails({ icon: '' })"
      />
    </div>
  </div>
</template>
