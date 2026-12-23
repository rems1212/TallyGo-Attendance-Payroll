import test from 'node:test'
import assert from 'node:assert/strict'
import { getFunctionErrorMessage } from '../src/utils/functionError.js'

test('function errors expose the safe JSON error returned by the Edge Function', async () => {
  const error = new Error('Edge Function returned a non-2xx status code')
  error.context = new Response(JSON.stringify({ error: 'Complete administrator MFA first.' }), { status: 403 })

  assert.equal(await getFunctionErrorMessage(error, 'Request failed.'), 'Complete administrator MFA first.')
})

test('function errors expose a JSON message when the Edge Function uses message', async () => {
  const error = new Error('Edge Function returned a non-2xx status code')
  error.context = new Response(JSON.stringify({ message: 'Recovery service is not configured.' }), { status: 500 })

  assert.equal(await getFunctionErrorMessage(error, 'Request failed.'), 'Recovery service is not configured.')
})

test('function errors retain HTTP status when the response has no readable detail', async () => {
  const error = new Error('Edge Function returned a non-2xx status code')
  error.context = new Response('not-json', { status: 503 })

  assert.equal(await getFunctionErrorMessage(error, 'Request failed.'), 'Request failed. (HTTP 503)')
})
