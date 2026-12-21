import type { Meta, StoryObj } from '@storybook/vue3-vite'

import ModeEdit from './examples/ModeEdit.vue'

// Not in BindableValue.stories.ts: this example runs a real editor, and the docs page, which
// renders the states only, would have to load the whole engine with it.
const meta: Meta = { title: 'Vue SDK/Primitives/BindableValue' }
export default meta

export const ModeEditing: StoryObj = { render: () => ModeEdit }
