import type { UIMessage } from 'ai'
import { computed, ref, type Ref } from 'vue'

import { conversations, reply, request, text } from './fixtures'
import { useSampleAttachments } from './useSampleAttachments'

const UNTITLED = 'New chat'
const ANSWER =
  'This is a **local preview response**. No model was called and no document was changed.'
const newId = () => crypto.randomUUID()

/** A part as it stands once its reply is stopped: nothing is left running. */
function settled(part: UIMessage['parts'][number]): UIMessage['parts'][number] {
  if (part.type === 'reasoning') return { ...part, state: 'done' }
  if ('toolCallId' in part && part.state === 'input-available') {
    return { ...part, state: 'output-error', errorText: 'Stopped in the story.' }
  }
  return part
}

/** Conversations kept in the story: every request gets the same answer and nothing is saved. */
export function usePlayground(initialId: string) {
  // Named, as Vue cannot work out the type of the parts of a message through a ref.
  const chats = ref<unknown>(conversations()) as Ref<ReturnType<typeof conversations>>
  const openId = ref(initialId)
  const notice = ref('')
  const profile = ref('balanced')
  const open = computed(() => chats.value.find(({ id }) => id === openId.value))

  function create() {
    const id = newId()
    chats.value.push({ id, title: UNTITLED, status: 'ready', messages: [] })
    openId.value = id
  }
  function remove() {
    chats.value = chats.value.filter(({ id }) => id !== openId.value)
    if (chats.value.length) openId.value = chats.value[0].id
    else create()
  }
  function rename(id: string, title: string) {
    for (const chat of chats.value) if (chat.id === id) chat.title = title
  }

  function answer(words = ANSWER) {
    if (!open.value) return
    open.value.messages.push(reply(newId(), [text(words)]))
    open.value.status = 'ready'
  }
  function send(words: string) {
    if (!open.value) return
    const { messages, title } = open.value
    if (title === UNTITLED && !messages.length) open.value.title = words
    messages.push(request(newId(), words))
    answer()
  }
  function regenerate() {
    // A request nothing answered is asked again; a reply is written anew in its place.
    const last = open.value?.messages.at(-1)
    if (last?.role === 'assistant') {
      last.parts = [text(`${ANSWER} (regenerated)`)]
      if (open.value) open.value.status = 'ready'
    } else if (last) answer()
  }
  function reword(messageId: string, words: string) {
    const from = open.value?.messages.findIndex(({ id }) => id === messageId) ?? -1
    if (from < 0) return
    open.value?.messages.splice(from)
    send(words)
  }
  function stop() {
    if (!open.value) return
    open.value.status = 'ready'
    for (const message of open.value.messages) message.parts = message.parts.map(settled)
  }

  return {
    openId,
    open,
    notice,
    profile,
    presentations: useSampleAttachments('request'),
    profiles: [
      { value: 'balanced', label: 'Balanced (mock)' },
      { value: 'fast', label: 'Fast (mock)' }
    ],
    choices: computed(() => chats.value.map(({ id, title }) => ({ value: id, label: title }))),
    saved: computed(() => Boolean(open.value?.messages.length)),
    history: computed(() =>
      chats.value.map(({ id, title }) => ({
        id,
        title,
        available: true,
        documentName: 'Demo document'
      }))
    ),
    create,
    remove,
    rename,
    send,
    regenerate,
    reword,
    stop,
    tell(words: string) {
      notice.value = words
    }
  }
}
