import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { TooltipProvider } from 'reka-ui'
import { expect, userEvent, within } from 'storybook/test'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import ChatComposer from './ChatComposer.vue'
import ChatTranscript from './ChatTranscript.vue'
import ChatHeader from './header/ChatHeader.vue'
import { usePlayground } from './stories/usePlayground'

interface Args {
  /** The conversation open at first, by its fixture id. */
  initialChat: string
  narrow: boolean
}

const ABOUT =
  'The real transcript and composer, composed with isolated story fixtures. Controls above the panel are test controls, not the chat’s own list. No credentials, model calls, document edits, or persistence.'

const STORY_CONTROLS = `
  <fieldset class="max-w-[420px] space-y-2 rounded border border-border p-3 text-xs">
    <legend class="px-1 text-muted">Story controls — not saved</legend>
    <AppSelect v-model="openId" :options="choices" label="Test conversation" />
    <div class="flex gap-2">
      <AppButton size="xs" @click="create">New fixture</AppButton>
      <AppButton size="xs" @click="remove">Delete fixture</AppButton>
    </div>
    <label v-if="open" class="flex items-center gap-2">Title
      <input v-model="open.title" class="min-w-0 flex-1 rounded border border-border bg-input p-1" />
    </label>
  </fieldset>`

const CHAT = `
  <section
    aria-label="Chat preview"
    class="flex h-[620px] w-[420px] max-w-full flex-col overflow-hidden rounded-xl border border-border bg-panel data-[narrow=true]:w-[300px]"
    :data-narrow="args.narrow"
  >
    <ChatHeader
      :heading="open?.title ?? ''" :saved="saved" :selected-id="openId"
      @create="create" @delete="remove" @rename="rename"
      @list="tell('Choose a conversation in the story controls.')"
      @save-trace="tell('Saving the trace is mocked in this story.')"
    />
    <ChatTranscript
      v-if="open" :key="open.id" interactive
      :messages="open.messages" :presentations="presentations" :status="open.status"
      @edit="reword" @regenerate="regenerate"
    />
    <p v-if="notice" role="status" class="px-3 py-2 text-xs text-muted">{{ notice }}</p>
    <ChatComposer
      :key="openId" :status="open?.status ?? 'ready'"
      @stop="stop" @submit="send"
      @settings="tell('These are mock profiles. Provider settings are unchanged.')"
    >
      <template #model>
        <div class="@container flex min-w-0 items-center">
          <AppSelect
            v-model="profile" :options="profiles" label="Mock model profile"
            :ui="{ trigger: 'min-w-0 shrink' }"
          />
        </div>
      </template>
    </ChatComposer>
  </section>`

const meta = {
  title: 'App/Chat/Playground',
  parameters: { docs: { description: { component: ABOUT } } },
  args: { initialChat: 'dashboard', narrow: false },
  render: (args) => ({
    components: {
      AppButton,
      AppSelect,
      ChatComposer,
      ChatHeader,
      ChatTranscript,
      TooltipProvider
    },
    setup: () => ({ args, ...usePlayground(args.initialChat) }),
    template: `<TooltipProvider><div class="max-w-full space-y-3">${STORY_CONTROLS}${CHAT}</div></TooltipProvider>`
  })
} satisfies Meta<Args>
export default meta
type Story = StoryObj<typeof meta>

const opening = (initialChat: string): Story => ({ args: { initialChat } })

export const Conversations: Story = {}
export const Empty: Story = opening('empty')
export const Streaming: Story = opening('streaming')
export const ToolError: Story = opening('error')
export const RevertedReply: Story = opening('reverted')
export const Narrow: Story = { args: { narrow: true } }
export const LongTitle: Story = { args: { initialChat: 'long-title', narrow: true } }

/** A conversation is started, answered, renamed and deleted, back to the first one. */
export const Interaction: Story = {
  async play({ canvasElement }) {
    const chat = within(canvasElement)
    const press = (name: string) => userEvent.click(chat.getByRole('button', { name }))

    await press('New fixture')
    const field = chat.getByRole('textbox', { name: /^Describe a change/ })
    await userEvent.type(field, 'Make a dashboard')
    await press('Send message')
    // The words of a reply fade in one by one, each in an element of its own.
    await expect(chat.getByRole('region', { name: 'Chat preview' })).toHaveTextContent(
      /local preview response/
    )

    const title = chat.getByRole('textbox', { name: 'Title' })
    await expect(title).toHaveValue('Make a dashboard')
    await userEvent.clear(title)
    await userEvent.type(title, 'My dashboard')

    await press('Delete fixture')
    await expect(title).toHaveValue('Monthly expense dashboard')
    await expect(chat.getByRole('button', { name: /Create Frame/ })).toBeVisible()
  }
}

/** Only a request nothing answered offers to go again; its new reply can then be written anew. */
export const FailedRequest: Story = {
  ...opening('failed-request'),
  async play({ canvasElement }) {
    const chat = within(canvasElement)
    await expect(chat.queryByRole('button', { name: 'Regenerate' })).toBeNull()
    await userEvent.click(chat.getByRole('button', { name: 'Retry' }))
    await expect(await chat.findByRole('button', { name: 'Regenerate' })).toBeVisible()
    await expect(chat.queryByRole('button', { name: 'Retry' })).toBeNull()
  }
}
