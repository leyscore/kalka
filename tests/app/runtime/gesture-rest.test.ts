import { afterEach, describe, expect, jest, test } from 'bun:test'

import { createGestureRest, followGestures } from '@/app/runtime/gesture-rest'

const page = new EventTarget()
followGestures(page)
const tell = (name: string) => page.dispatchEvent(new Event(name))

afterEach(() => {
  jest.useRealTimers()
  tell('pointerup')
})

describe('work that waits for the end of a gesture', () => {
  test('runs at once when nothing moves', () => {
    jest.useFakeTimers()
    jest.advanceTimersByTime(1000)
    const task = jest.fn()
    createGestureRest(task, 5000).run()
    expect(task).toHaveBeenCalledTimes(1)
  })

  test('waits for the button to come up, and runs once however often it is asked', () => {
    jest.useFakeTimers()
    const task = jest.fn()
    const rest = createGestureRest(task, 5000)
    tell('pointerdown')
    rest.run()
    jest.advanceTimersByTime(2000)
    rest.run()
    expect(task).not.toHaveBeenCalled()
    tell('pointerup')
    jest.advanceTimersByTime(1000)
    expect(task).toHaveBeenCalledTimes(1)
  })

  test('waits for a scroll to end', () => {
    jest.useFakeTimers()
    const task = jest.fn()
    tell('wheel')
    createGestureRest(task, 5000).run()
    expect(task).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1000)
    expect(task).toHaveBeenCalledTimes(1)
  })

  test('does not wait for ever, nor once it is cancelled', () => {
    jest.useFakeTimers()
    const [late, cancelled] = [jest.fn(), jest.fn()]
    tell('pointerdown')
    createGestureRest(late, 5000).run()
    const rest = createGestureRest(cancelled, 5000)
    rest.run()
    rest.cancel()
    jest.advanceTimersByTime(4000)
    expect(late).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1200)
    expect(late).toHaveBeenCalledTimes(1)
    expect(cancelled).not.toHaveBeenCalled()
  })
})
