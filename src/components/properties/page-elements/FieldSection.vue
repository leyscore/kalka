<script setup lang="ts">
import { computed } from 'vue'

import type { PageFieldEdit } from '@kalka/core/editor'
import { useI18n, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { fieldSettings, fieldTypes } from '@/app/editor/page-elements/field-types'
import DraftField from '@/components/properties/fields/DraftField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import OptionList from './OptionList.vue'
import SwitchRow from './SwitchRow.vue'

/** What a form control of a page kept as it was written is, does and holds. */
const editor = useEditorStore()
const { panels } = useI18n()

const selected = useSceneComputed(() => {
  const [id, ...others] = editor.state.selectedIds
  return id === undefined || others.length > 0 ? null : editor.pageField(id)
})
const field = computed(() => selected.value?.field)
const settings = computed(() => field.value && fieldSettings(field.value))
const types = computed(() => (field.value ? fieldTypes(field.value, panels.value) : []))
const limits = computed(
  () =>
    [
      { name: 'min', label: panels.value.fieldMin },
      { name: 'max', label: panels.value.fieldMax },
      { name: 'step', label: panels.value.fieldStep }
    ] as const
)
const switches = computed(() => [
  ...(settings.value?.canRequire ? [{ name: 'required', label: panels.value.fieldRequired }] : []),
  { name: 'disabled', label: panels.value.fieldDisabled },
  ...(settings.value?.hasOptions ? [{ name: 'multiple', label: panels.value.fieldMultiple }] : [])
])

const read = (name: string) => field.value?.attributes[name] ?? ''

function edit(change: PageFieldEdit) {
  if (selected.value) void editor.editPageField(selected.value.layer, change)
}

/** Writes an attribute; one left empty is taken out of the code. */
function write(name: string, entry: string) {
  const value = entry.trim()
  if (value !== read(name)) edit({ kind: 'attribute', name, value: value || null })
  return true
}

const flip = (name: string, on: boolean) => edit({ kind: 'attribute', name, value: on ? '' : null })

function type(value: string) {
  if (value !== field.value?.value) edit({ kind: 'value', value })
  return true
}
</script>

<template>
  <PanelSection
    v-if="field && settings"
    :label="settings.isButton ? panels.formButton : panels.formField"
    data-test-id="field-section"
  >
    <div class="flex flex-col gap-2">
      <PanelFieldGroup v-if="types.length > 0" :label="panels.fieldType">
        <AppSelect
          data-property="field-type"
          :label="panels.fieldType"
          :model-value="field.type"
          :options="types"
          @update:model-value="(value) => edit({ kind: 'attribute', name: 'type', value })"
        />
      </PanelFieldGroup>
      <PanelFieldGroup v-if="settings.hasPlaceholder" :label="panels.fieldPlaceholder">
        <DraftField
          data-property="field-placeholder"
          :accept="(entry) => write('placeholder', entry)"
          :label="panels.fieldPlaceholder"
          :value="read('placeholder')"
        />
      </PanelFieldGroup>
      <PanelFieldGroup v-if="settings.hasValue" :label="panels.fieldValue">
        <DraftField
          data-property="field-value"
          :accept="type"
          :label="panels.fieldValue"
          :value="field.value"
        />
      </PanelFieldGroup>
      <PanelFieldGroup v-if="settings.hasOptions" :label="panels.fieldOptions">
        <OptionList class="w-full" :field="field" @edit="edit" />
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.fieldName">
        <DraftField
          data-property="field-name"
          :accept="(entry) => write('name', entry)"
          :label="panels.fieldName"
          :value="read('name')"
        />
      </PanelFieldGroup>
      <div v-if="settings.hasRange" class="grid grid-cols-3 gap-2">
        <PanelFieldGroup v-for="{ name, label } in limits" :key="name" :label="label">
          <DraftField
            :accept="(entry) => write(name, entry)"
            :data-property="`field-${name}`"
            :label="label"
            :value="read(name)"
          />
        </PanelFieldGroup>
      </div>
      <SwitchRow
        v-if="settings.isTicked"
        data-property="field-checked"
        :label="panels.fieldChecked"
        :on="'checked' in field.attributes"
        @change="(value) => edit({ kind: 'checked', value })"
      />
      <SwitchRow
        v-for="{ name, label } in switches"
        :key="name"
        :data-property="`field-${name}`"
        :label="label"
        :on="name in field.attributes"
        @change="(on) => flip(name, on)"
      />
    </div>
  </PanelSection>
</template>
