<script setup lang="ts">
import page from '#demo-document/pages/learn-the-basics.html?raw'
import { onMounted, useTemplateRef, watch } from 'vue'

import styles from '#demo-document/styles.css?raw'

/**
 * Learn the basics, the demo every visitor opens, drawn as the welcome's design on the canvas.
 * Its own HTML and CSS sit in a shadow root, so neither leaks into the welcome nor takes its
 * styles. Its sections show one by one as the agent writes them, and `edited` turns its title
 * blue, as asked in the chat.
 */
const {
  shown,
  edited = false,
  voiced = false
} = defineProps<{
  /** How many of the board's sections are on the canvas yet. */
  shown: number
  edited?: boolean
  /** The keys strip turned blue, as asked by voice. */
  voiced?: boolean
}>()

/** The document names its fonts as a designer does; the app loads them as variable fonts. */
function withAppFonts(source: string): string {
  return source.replace(/(Bricolage Grotesque|Geist Mono|Geist)(?! Variable)/g, '$1 Variable')
}

const body = withAppFonts(
  (page.match(/<body[^>]*>([\s\S]*)<\/body>/)?.[1] ?? '').replace(/ data-kalka-props='[^']*'/g, '')
)
const SCENE_CSS = `
:host { display: block; }
.board > * { transition: opacity 500ms ease, translate 500ms ease; }
.board > [data-off] { opacity: 0; translate: 0 -6px; }
.title > span { transition: color 700ms ease; }
.board[data-edited] .title > span:first-child { color: #2F5BEA !important; }
.strip { transition: background-color 700ms ease; }
.board[data-voiced] .strip { background-color: #2F5BEA !important; }
@media (prefers-reduced-motion: reduce) { .board > *, .title > span, .strip { transition: none; } }
`

const host = useTemplateRef<HTMLElement>('host')
let board: HTMLElement | null = null

function paint(): void {
  if (!board) return
  Array.from(board.children).forEach((section, index) => {
    section.toggleAttribute('data-off', index >= shown)
  })
  board.toggleAttribute('data-edited', edited)
  board.toggleAttribute('data-voiced', voiced)
}

onMounted(() => {
  if (!host.value) return
  const root = host.value.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${withAppFonts(styles)}${SCENE_CSS}</style>${body}`
  board = root.querySelector<HTMLElement>('.board')
  paint()
})
watch(() => [shown, edited, voiced], paint)
</script>

<template>
  <div ref="host" />
</template>
