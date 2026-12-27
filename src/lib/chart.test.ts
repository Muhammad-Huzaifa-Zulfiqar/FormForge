import { expect, it } from 'vitest'
import { axisTicks, dayLabel } from './chart'

it('picks round axis numbers that cover the highest value', () => {
  expect(axisTicks(0)).toEqual([0, 1])
  expect(axisTicks(1)).toEqual([0, 1])
  expect(axisTicks(3)).toEqual([0, 1, 2, 3])
  expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8])
  expect(axisTicks(101)).toEqual([0, 50, 100, 150])
  for (let n = 1; n < 5000; n += 7) {
    const ticks = axisTicks(n)
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(n)
    expect(ticks.length).toBeLessThanOrEqual(5)
    expect(ticks.every(Number.isInteger)).toBe(true)
  }
})
it('writes days the same way in every time zone', () => {
  expect(dayLabel('2026-12-27')).toBe('27 Dec')
  expect(dayLabel('2026-01-01', true)).toBe('1 January 2026')
})
