---
title: SDK components
description: Props, events and slots of every component in @kalka/vue.
---

<script setup lang="ts">
import { data } from './components.data'
import BindableValueStates from '#vue/primitives/BindableValue/examples/States.vue'
import FillStates from '#vue/primitives/Fill/examples/States.vue'
import NumberFieldStates from '#vue/primitives/NumberField/examples/States.vue'
import PropertySectionStates from '#vue/primitives/PropertySection/examples/States.vue'
</script>

# SDK components

None of these has a style of its own. A `Root` holds the state of its family, the other parts go
inside it, and their state is on the element as `data-*` attributes to style by.

## Examples

### Numbers

Drag the label, use the arrow keys, or type a sum such as `12*8+4`. `+10` and `*2` start from the
current value, and `50%` is half of `max`.

<NumberFieldStates />

### Values from variables

<BindableValueStates />

### Fills

<FillStates />

### Sections of a panel

<PropertySectionStates />

<SdkComponents :families="data" />
