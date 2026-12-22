<script setup lang="ts">
import { computed, ref } from 'vue'

import type { ComponentPropertyType } from '@kalka/scene-graph'
import { useComponentPropertyAuthoring, usePanelMessages } from '@kalka/vue'
import type { ComponentBinding } from '@kalka/vue'

import ReorderList from '@/components/properties/item-list/ReorderList.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import AddPropertyMenu from './AddPropertyMenu.vue'
import ExposedInstanceList from './ExposedInstanceList.vue'
import { freeName } from './free-name'
import NestedInstancePicker from './NestedInstancePicker.vue'
import PropertyBindings from './PropertyBindings.vue'
import PropertyRow from './PropertyRow.vue'
import PropertyValueField from './PropertyValueField.vue'
import VariantValueList from './variant/VariantValueList.vue'
import VariantConflict from './VariantConflict.vue'

/** What the selected main component lets its instances change: its properties and exposed parts. */
const authoring = useComponentPropertyAuthoring()
const { componentSet, conflicts, context, definitions, editable, nestedInstances, rows } = authoring
const panels = usePanelMessages()
const pickingNested = ref(false)

type Row = (typeof rows.value)[number]
type Property = Extract<Row, { kind: 'property' }>['property']

/** The section belongs to the component itself, not to the layers inside it. */
const owner = computed(() => {
  const type = context.value?.node.type
  return type === 'COMPONENT' || type === 'COMPONENT_SET' ? context.value?.owner : undefined
})
const exposed = computed(() => nestedInstances.value.filter((instance) => instance.exposed))

/** A variant's own properties follow the set's and cannot be moved among them. */
const belongsToOwner = (row: Row) =>
  row.kind === 'variant' || row.property.ownerId === owner.value?.id

function move(propertyId: string, index: number) {
  if (owner.value) authoring.move(owner.value.id, propertyId, index)
}

/** The value a new property starts with; a swap shows the first component that fits. */
function startValue(type: ComponentPropertyType, name: string): string {
  switch (type) {
    case 'TEXT':
      return name
    case 'BOOLEAN':
      return 'true'
    default:
      return authoring.swapOptions('').find((choice) => !choice.disabled)?.value ?? ''
  }
}

function add(type: ComponentPropertyType, label: string) {
  if (type === 'VARIANT') authoring.addVariantProperty()
  else if (owner.value) {
    const name = freeName(label, definitions.value)
    authoring.create(owner.value.id, name, type, startValue(type, name))
  }
}

function summary({ defaultValue, type }: Property) {
  return type === 'INSTANCE_SWAP' ? authoring.componentName(defaultValue) : defaultValue
}

function unlink({ field, nodeId }: ComponentBinding) {
  if (field !== 'SLOT_CONTENT') authoring.bind(nodeId, field, null)
}
</script>

<template>
  <NestedInstancePicker
    v-if="context && owner"
    v-model:open="pickingNested"
    :disabled="!editable"
    :instances="nestedInstances"
    @expose="authoring.setExposed"
  >
    <PanelSection
      :key="context.node.id"
      data-test-id="component-property-list"
      :label="panels.properties"
      :empty="!rows.length && !exposed.length && !conflicts.length"
    >
      <template #actions>
        <AddPropertyMenu
          :disabled="!editable"
          :nested="nestedInstances.length > 0"
          :variants="!!componentSet"
          @add="add"
          @expose-nested="pickingNested = true"
        />
      </template>

      <VariantConflict
        v-for="{ componentIds, label } in conflicts"
        :key="label"
        :count="componentIds.length"
        :values="label"
        @select="authoring.selectNodes(componentIds)"
      />

      <ReorderList
        v-if="rows.length"
        v-slot="{ item: row }"
        class="-mx-1.5"
        :items="rows"
        :movable="belongsToOwner"
        row-class="data-[dragging]:opacity-50"
        @move="move"
      >
        <PropertyRow
          v-if="row.kind === 'variant'"
          kind="VARIANT"
          :disabled="!editable"
          :name="row.variant.name"
          :summary="row.variant.values.join(', ')"
          @remove="authoring.removeVariantProperty(row.id)"
          @rename="(name) => authoring.renameVariantProperty(row.id, name)"
        >
          <PanelFieldGroup :label="panels.variantValues">
            <VariantValueList
              :property="row.variant"
              :disabled="!editable"
              :add="(value) => authoring.addVariantValue(row.id, value)"
              :remove="(value, heir) => authoring.removeVariantValue(row.id, value, heir)"
              :rename="(value, next) => authoring.renameVariantValue(row.id, value, next)"
              :reorder="(values) => authoring.reorderVariantValues(row.id, values)"
            />
          </PanelFieldGroup>
        </PropertyRow>
        <PropertyRow
          v-else
          :disabled="!editable"
          :kind="row.property.type"
          :name="row.property.name"
          :summary="summary(row.property)"
          @remove="authoring.remove(row.property.ownerId, row.id)"
          @rename="(name) => authoring.rename(row.property.ownerId, row.id, name)"
        >
          <PanelFieldGroup :label="panels.componentPropertyDefault">
            <div class="flex">
              <PropertyValueField
                :choices="
                  row.property.type === 'INSTANCE_SWAP' ? authoring.swapOptions(row.id) : []
                "
                :disabled="!editable"
                :kind="row.property.type"
                :label="panels.componentPropertyDefault"
                :value="row.property.defaultValue"
                @update="(value) => authoring.setDefault(row.property.ownerId, row.id, value)"
              />
            </div>
          </PanelFieldGroup>
          <PanelFieldGroup v-if="row.property.bindingGroups.length" :label="panels.layers">
            <div class="flex flex-col gap-0.5">
              <PropertyBindings
                :disabled="!editable"
                :groups="row.property.bindingGroups"
                :total-variants="authoring.variantCount.value"
                @select="authoring.select"
                @unbind="unlink"
              />
            </div>
          </PanelFieldGroup>
        </PropertyRow>
      </ReorderList>

      <ExposedInstanceList
        v-if="exposed.length"
        :disabled="!editable"
        :instances="exposed"
        @hide="(id) => authoring.setExposed(id, false)"
        @select="authoring.select"
      />
    </PanelSection>
  </NestedInstancePicker>
</template>
