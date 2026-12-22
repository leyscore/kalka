<script setup lang="ts">
import { computed, type Component } from 'vue'
import Anthropic from '~icons/ai/anthropic'
import ClaudeCode from '~icons/ai/claudecode'
import Codex from '~icons/ai/codex'
import DeepSeek from '~icons/ai/deepseek'
import ElevenLabs from '~icons/ai/elevenlabs'
import Gemini from '~icons/ai/gemini'
import GeminiCLI from '~icons/ai/geminicli'
import Groq from '~icons/ai/groq'
import LMStudio from '~icons/ai/lmstudio'
import MiniMax from '~icons/ai/minimax'
import Ollama from '~icons/ai/ollama'
import OpenAI from '~icons/ai/openai'
import OpenRouter from '~icons/ai/openrouter'
import Zai from '~icons/ai/zai'
import Robot from '~icons/hugeicons/bot'
import Server from '~icons/hugeicons/server'

import BrandMark from '@/components/brand/BrandMark.vue'

/** The mark of a provider, a coding agent or a server app such as Ollama; a server otherwise. */
const { provider } = defineProps<{ provider: string }>()

const MARKS = new Map<string, Component>([
  ['openai', OpenAI],
  ['anthropic', Anthropic],
  ['google', Gemini],
  ['openrouter', OpenRouter],
  ['elevenlabs', ElevenLabs],
  ['groq', Groq],
  ['deepseek', DeepSeek],
  ['minimax', MiniMax],
  ['zai', Zai],
  ['ollama', Ollama],
  ['lmstudio', LMStudio],
  ['acp:codex', Codex],
  ['acp:claude-code', ClaudeCode],
  ['acp:gemini-cli', GeminiCLI],
  ['harness:pi', Robot]
])
const mark = computed(() => MARKS.get(provider) ?? Server)
</script>

<template>
  <!-- Kalka's own mark keeps its colours; the others take that of the text beside them. -->
  <BrandMark
    v-if="provider === 'kalka'"
    class="size-4 shrink-0"
    variant="micro"
    decorative
    data-slot="provider-logo"
  />
  <component
    :is="mark"
    v-else
    class="size-4 shrink-0"
    aria-hidden="true"
    data-slot="provider-logo"
  />
</template>
