import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, screen, userEvent, within } from 'storybook/test'

import BehaviourDemo from './examples/States.vue'

const meta: Meta = {
  title: 'App/Editor/Properties/Behaviour',
  component: BehaviourDemo,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Makes a main component act as a control in preview: what holds its values, which layers are its parts, and how its states look.'
      }
    },
    // Four sections side by side share one name, which never happens in the editor.
    a11y: { config: { rules: [{ enabled: false, id: 'landmark-unique' }] } }
  }
}

export default meta

/** Chooses `option` from the list `control` opens, then waits for the demo to report `event`. */
function choosing(control: { role: string; name: string }, option: string | RegExp, event: string) {
  return async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const demo = within(canvasElement)
    await userEvent.click(demo.getByRole(control.role, { name: control.name }))
    await userEvent.click(await screen.findByRole('option', { name: option }))
    await expect(await demo.findByText(event)).toBeVisible()
  }
}

export const States: StoryObj = {}

export const AddBehaviour: StoryObj = {
  play: choosing({ role: 'button', name: 'Add behaviour' }, /Slider/, 'add slider')
}

export const MapState: StoryObj = {
  play: choosing({ role: 'combobox', name: 'Pressed state' }, 'None', 'pressed → default')
}

export const CreateMissing: StoryObj = {
  async play({ canvasElement }) {
    const demo = within(canvasElement)
    const [lacksText] = demo.getAllByRole('status')
    await expect(lacksText).toHaveTextContent('Still needed: Text.')
    await userEvent.click(demo.getByRole('button', { name: 'Add text layer' }))
    await expect(await demo.findByText('create text Text for value')).toBeVisible()
  }
}
