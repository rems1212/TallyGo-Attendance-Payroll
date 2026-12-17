import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesAmountRange, paginateItems } from '../src/utils/listFilters.js'

test('amount ranges support exact matches and inclusive minimum/maximum bounds', () => {
  assert.equal(matchesAmountRange(125, '125', '125'), true)
  assert.equal(matchesAmountRange(125, '100', '150'), true)
  assert.equal(matchesAmountRange(99.99, '100', ''), false)
  assert.equal(matchesAmountRange(150.01, '', '150'), false)
  assert.equal(matchesAmountRange(-25, '-30', '-20'), true)
})

test('pagination slices page-sized lists and clamps page numbers after filtering', () => {
  const items = Array.from({ length: 23 }, (_, index) => index + 1)
  assert.deepEqual(paginateItems(items, 1, 10), items.slice(0, 10))
  assert.deepEqual(paginateItems(items, 3, 10), [21, 22, 23])
  assert.deepEqual(paginateItems(items.slice(0, 4), 8, 10), [1, 2, 3, 4])
  assert.deepEqual(paginateItems([], 1, 10), [])
})
