// Payment signature compare: wrong, short and non-ASCII signatures are refused without throwing.
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/nomnom_test'

import assert from 'node:assert/strict'
import { test } from 'node:test'

const { sameSignature } = await import('../src/payments/razorpay.js')

test('sameSignature compares bytes safely', () => {
  const sig = 'a'.repeat(64)
  assert.equal(sameSignature(sig, sig), true)
  assert.equal(sameSignature(sig, 'b'.repeat(64)), false)
  assert.equal(sameSignature(sig, 'a'.repeat(63)), false)
  assert.equal(sameSignature(sig, 'é'.repeat(64)), false)
  assert.equal(sameSignature(sig, undefined), false)
})
