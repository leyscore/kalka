import type { SdkComponent } from '#docs/sdk/component-meta'
import { h, type FunctionalComponent } from 'vue'

import SdkTable from './SdkTable.vue'

/** A row as a page writes it by hand, which may leave out what the sources always say. */
type Written<Row> = Pick<Row, keyof Row & ('name' | 'description')> & Partial<Row>
type Table<Row> = FunctionalComponent<{ rows: Array<Written<Row>> }>

const type = { field: 'type', label: 'Type', chip: true } as const
const description = { field: 'description', label: 'Description' } as const

function table<Row extends SdkComponent['props' | 'events' | 'slots' | 'exposed'][number]>(
  heading: string,
  columns: ReadonlyArray<{ field: keyof Row & string; label: string; chip?: boolean }>
): Table<Row> {
  const component: Table<Row> = ({ rows }) => h(SdkTable, { heading, columns, rows })
  component.props = ['rows']
  return component
}

export const SdkPropsTable = table<SdkComponent['props'][number]>('Prop', [
  { field: 'default', label: 'Default', chip: true },
  type
])
export const SdkEventsTable = table<SdkComponent['events'][number]>('Event', [
  { field: 'payload', label: 'Payload', chip: true },
  description
])
export const SdkSlotsTable = table<SdkComponent['slots'][number]>('Slot', [
  { field: 'props', label: 'Props', chip: true },
  description
])
export const SdkExposedTable = table<SdkComponent['exposed'][number]>('Exposed', [
  type,
  description
])
