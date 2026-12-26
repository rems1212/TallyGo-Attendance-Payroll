import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  OFFLINE_QUEUE_READ_ERROR_MESSAGE,
  OfflineQueueReadError,
  readOfflineQueue,
} from '../src/utils/offlineQueue.js'

function withLocalStorage(storage, callback) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  })
  try {
    callback()
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  }
}

test('offline queue rejects unreadable storage and corrupt or unexpected queue shapes', () => {
  withLocalStorage({
    getItem() {
      throw new Error('browser storage denied')
    },
  }, () => {
    assert.throws(readOfflineQueue, {
      name: 'OfflineQueueReadError',
      message: OFFLINE_QUEUE_READ_ERROR_MESSAGE,
    })
  })

  withLocalStorage({
    getItem: () => '{invalid json',
  }, () => {
    assert.throws(readOfflineQueue, OfflineQueueReadError)
  })

  withLocalStorage({
    getItem: () => JSON.stringify([{ id: 'missing-worker' }]),
  }, () => {
    assert.throws(readOfflineQueue, OfflineQueueReadError)
  })
})

test('worker screens surface unreadable offline queue storage as non-blocking alerts', async () => {
  const [dashboard, camera] = await Promise.all([
    readFile(new URL('../src/features/auth/WorkerDashboard.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/features/auth/WorkerCameraGate.jsx', import.meta.url), 'utf8'),
  ])

  assert.match(dashboard, /caughtError instanceof OfflineQueueReadError/)
  assert.match(dashboard, /OFFLINE_QUEUE_READ_ERROR_MESSAGE/)
  assert.match(dashboard, /role="alert"[\s\S]*?queueError/)
  assert.match(camera, /caughtError instanceof OfflineQueueReadError/)
  assert.match(camera, /OFFLINE_QUEUE_READ_ERROR_MESSAGE/)
  assert.match(camera, /role="alert"[\s\S]*?queueError/)
})
