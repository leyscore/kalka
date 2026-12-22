---
title: SDK composables and functions
description: What the composables and functions of @kalka/vue take and return.
---

<script setup lang="ts">
import { data } from './composables.data'
</script>

# SDK composables and functions

A composable without arguments works on the editor given to `provideEditor` above it. The lists of
what a composable returns have its state first or last, as its source does; state is always a ref.

<SdkFunctions :groups="data" />
