import { expect, test, type Page } from '@playwright/test'

import { PanelBench } from '#tests/helpers/panel'

/**
 * Mounts a select on its own in the page, opened by its own trigger or by an icon button, and
 * hands over what a parent of it would hold.
 */
function mountSelect(page: Page, trigger: 'default' | 'icon') {
  return page.evaluateHandle(async (kind) => {
    const load = async (...paths: string[]) => Promise.all(paths.map((path) => import(path)))
    const [vue, select, button] = await load(
      '/node_modules/.vite/deps/vue.js',
      '/src/components/ui/select/AppSelect.vue',
      '/src/components/ui/button/IconButton.vue'
    )
    const label = 'Choose style'
    const props = vue.reactive({
      label,
      modelValue: 'first',
      disabled: false,
      options: ['First', 'Second'].map((name) => ({ value: name.toLowerCase(), label: name })),
      'data-command': 'choose-test-style',
      'onUpdate:modelValue': (next: string) => (props.modelValue = next)
    })
    const slots = kind === 'icon' && { trigger: () => vue.h(button.default, { label }) }
    const app = vue.createApp(() => vue.h(select.default, { ...props }, slots || undefined))
    const host = document.body.appendChild(document.createElement('div'))
    host.dataset.slot = 'mounted-select'
    app.mount(host)
    return { props }
  }, trigger)
}

const TRIGGERS = { default: 'default value', icon: 'custom icon' } as const

for (const kind of ['default', 'icon'] as const)
  test(`Select ${TRIGGERS[kind]} trigger preserves keyboard selection`, async ({ page }) => {
    await new PanelBench(page).open()
    const mounted = await mountSelect(page, kind)
    const host = page.locator('[data-slot="mounted-select"]')
    const trigger = host.getByRole('combobox', { name: 'Choose style' })
    const second = page.getByRole('option', { name: 'Second', exact: true })
    await expect(trigger).toHaveCount(1)
    await expect(host.locator('button button')).toHaveCount(0)
    await expect(trigger).toHaveAttribute('data-command', 'choose-test-style')

    // Choosing with the keyboard, then closing with it, gives the focus back to the trigger.
    await trigger.press('Enter')
    await expect(second).toBeVisible()
    await second.press('Enter')
    await expect.poll(() => mounted.evaluate(({ props }) => props.modelValue)).toBe('second')
    await expect(trigger).toBeFocused()
    await trigger.press('Enter')
    await expect(second).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    if (kind === 'default') await expect(trigger).toHaveText('Second')

    await mounted.evaluate(({ props }) => {
      props.disabled = true
    })
    await expect(trigger).toBeDisabled()
    await trigger.dispatchEvent('click')
    await expect(page.getByRole('option')).toHaveCount(0)
  })
