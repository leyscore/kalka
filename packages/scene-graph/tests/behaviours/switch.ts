import { defines } from '../helpers/properties'
import { component, stage, variants } from '../helpers/stage'

/** A switch that is on or off, and drawn differently when hovered, with a slot for its thumb. */
export function switchSet() {
  const s = stage(
    variants(
      'Switch',
      defines(
        ['state', 'VARIANT', 'Off', { name: 'State', variantOptions: ['Off', 'On'] }],
        ['look', 'VARIANT', 'Default', { name: 'Look', variantOptions: ['Default', 'Hover'] }],
        ['thumb', 'SLOT', '', { name: 'Thumb' }]
      ),
      component('State=On', { componentPropertyValues: { State: 'On' } })
    )
  )
  return { graph: s.graph, layer: s.layer, set: s.layer('Switch') }
}
