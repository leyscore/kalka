<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { VariableTokenFields } from '@kalka/core/editor'
import {
  cssNameCodeSyntax,
  explicitCSSName,
  loadTokenValidator,
  parseCSSName
} from '@kalka/dom-css/export'
import { TOKEN_UNITS, type VariableCollection } from '@kalka/scene-graph'
import { useI18n, useSceneComputed } from '@kalka/vue'

import { aliasCandidates } from '@/app/editor/tokens/aliases'
import type { TokenRow } from '@/app/editor/tokens/list'
import { TOKEN_SCOPES, withScope, type TokenScope } from '@/app/editor/tokens/scopes'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { useSlotClasses } from '@/components/ui/styles'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import CheckedField from '@/components/variables/inspector/CheckedField.vue'
import DraftInput from '@/components/variables/inspector/DraftInput.vue'
import TokenValue from '@/components/variables/inspector/TokenValue.vue'
import { useDraft } from '@/components/variables/inspector/useDraft'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import theme, { type InspectorLayout } from '@/theme/tokens/inspector'

/** Everything about one token: its names, its value in each mode, and where it may be used. */
const {
  row,
  collection,
  layout = 'side'
} = defineProps<{ row: TokenRow; collection: VariableCollection; layout?: InspectorLayout }>()

const { variables: messages } = useI18n()
const { editor, remove } = useTokensPanel()
const classes = useSlotClasses(
  () => tv(theme)({ layout }),
  () => undefined
)

const token = computed(() => row.variable)
const isNumber = computed(() => token.value.type === 'FLOAT')
const alone = computed(() => collection.modes.length === 1)
const scopes = computed<readonly TokenScope[]>(() => TOKEN_SCOPES[token.value.type])
const candidates = useSceneComputed(() => aliasCandidates(editor.graph, row.variable))

function update(fields: Partial<VariableTokenFields>) {
  editor.updateVariableToken(token.value.id, fields)
}

/** What a custom property may be called is for the browser's CSS parser to say, once loaded. */
const validator = computedAsync(loadTokenValidator, null)
const isCSSName = (name: string) => validator.value?.name(name) ?? true
/** Takes `--name` and `var(--name)` too, as they are copied from a stylesheet. */
function cleanCSSName(text: string) {
  const name = text.trim()
  return parseCSSName(name) ?? name
}
function setCSSName(name: string) {
  const WEB = name ? cssNameCodeSyntax(name) : undefined
  update({ codeSyntax: { ...token.value.codeSyntax, WEB } })
}

const AUTO = 'auto'
const unit = computed({
  get: () => token.value.unit ?? AUTO,
  set: (picked: string) => update({ unit: TOKEN_UNITS.find((known) => known === picked) })
})
const units = computed(() => [
  { value: AUTO, label: messages.value.unitAuto },
  ...TOKEN_UNITS.map((known) => ({ value: known, label: known }))
])

const { draft: description, save: saveDescription } = useDraft(
  () => token.value.description,
  (text) => {
    if (text !== token.value.description) update({ description: text })
    return undefined
  }
)
</script>

<template>
  <aside :class="classes.root" data-test-id="token-inspector">
    <section :class="classes.section">
      <label :class="classes.field">
        <span :class="classes.label">{{ messages.name }}</span>
        <DraftInput
          :key="token.id"
          required
          :stored="token.name"
          :apply="(name) => editor.renameVariable(token.id, name)"
        />
      </label>
      <CheckedField
        :key="token.id"
        prefix="--"
        :label="messages.cssName"
        :stored="explicitCSSName(token) ?? ''"
        :placeholder="row.cssName"
        :clean="cleanCSSName"
        :valid="isCSSName"
        :apply="setCSSName"
        :problem="messages.cssNameInvalid"
        :hint="messages.cssNameHint"
        data-test-id="variables-css-name"
      />
      <label v-if="isNumber" :class="classes.field">
        <span :class="classes.label">{{ messages.unit }}</span>
        <AppSelect v-model="unit" :options="units" />
      </label>
    </section>

    <section :class="classes.section">
      <h3 :class="classes.heading">{{ alone ? messages.value : messages.values }}</h3>
      <TokenValue
        v-for="mode in collection.modes"
        :key="mode.modeId"
        :row="row"
        :mode="mode"
        :alone="alone"
        :candidates="candidates"
      />
      <span v-if="isNumber" :class="classes.hint">{{ messages.expressionHint }}</span>
    </section>

    <section v-if="scopes.length > 0" :class="classes.section">
      <h3 :class="classes.heading">{{ messages.scopes }}</h3>
      <label v-for="{ scope, label } in scopes" :key="scope" :class="classes.check">
        <AppCheckbox
          :model-value="token.scopes?.includes(scope)"
          :ariaLabel="messages[label]"
          @update:model-value="update({ scopes: withScope(token.scopes, scope, $event) })"
        />
        {{ messages[label] }}
      </label>
    </section>

    <section :class="classes.section">
      <h3 :class="classes.heading">{{ messages.description }}</h3>
      <AppTextarea v-model="description" :rows="2" @change="saveDescription" />
    </section>

    <section :class="classes.section">
      <label :class="classes.check">
        <AppCheckbox
          :model-value="token.hiddenFromPublishing"
          :ariaLabel="messages.hiddenFromPublishing"
          data-test-id="variables-hidden-from-publishing"
          @update:model-value="update({ hiddenFromPublishing: $event })"
        />
        {{ messages.hiddenFromPublishing }}
      </label>
      <span :class="classes.hint">{{ messages.hiddenFromPublishingHint }}</span>
    </section>

    <section :class="classes.section">
      <AppButton
        class="self-start"
        size="sm"
        variant="ghost"
        color="error"
        data-test-id="variables-delete-variable"
        @click="remove([token.id])"
      >
        <template #leading><icon-hugeicons-delete-02 class="size-3.5" /></template>
        {{ messages.deleteVariable }}
      </AppButton>
    </section>
  </aside>
</template>
