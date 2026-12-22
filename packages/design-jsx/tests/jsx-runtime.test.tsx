/** @jsxImportSource @kalka/design-jsx */
import { expect, test } from 'bun:test'

import { Frame, Text, solid } from '#design-jsx/index'

const [first, second] = ['Monday', 'Tuesday'].map((day) => Text({ children: day }))

test('TSX makes the elements that calling them makes', () => {
  const paint = solid('#ffcc00')
  const called = Frame({ w: 90, fill: paint, children: [Text({ size: 9, children: 'Monday' })] })
  expect(
    <Frame w={90} fill={paint}>
      <Text size={9}>Monday</Text>
    </Frame>
  ).toEqual(called)
})

test('lists and fragments in TSX are the elements in them', () => {
  const listed = (
    <Frame>
      {['Monday', 'Tuesday'].map((day) => (
        <Text>{day}</Text>
      ))}
    </Frame>
  )
  const grouped = (
    <Frame>
      <>
        <Text>Monday</Text>
        <Text>Tuesday</Text>
      </>
    </Frame>
  )
  expect(listed.children).toEqual([first, second])
  expect(grouped.children).toEqual([first, second])
})
