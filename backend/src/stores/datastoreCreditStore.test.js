import { describe, expect, it } from 'vitest'
import { DatastoreCreditStore } from './datastoreCreditStore.js'

class FakeDatastore {
  constructor() {
    this.entities = new Map()
  }

  key(parts) {
    if (Buffer.byteLength(parts.at(-1)) > 1500) throw new Error('Entity name exceeds the Datastore limit')
    return parts.join(':')
  }

  async get(key) {
    return [this.entities.get(key)]
  }

  async save(entry) {
    if (Array.isArray(entry.data)) {
      for (const field of entry.data) {
        if (!field.excludeFromIndexes && typeof field.value === 'string' && Buffer.byteLength(field.value) > 1500) {
          throw new Error('Indexed string exceeds the Datastore limit')
        }
      }
      this.entities.set(entry.key, Object.fromEntries(entry.data.map(field => [field.name, field.value])))
      return
    }
    this.entities.set(entry.key, entry.data)
  }
}

describe('DatastoreCreditStore', () => {
  it('creates and resets monthly free allowance accounts', async () => {
    const store = createStore()

    await expect(store.getAccount('customer-1', '2026-06')).resolves.toMatchObject({
      customerId: 'customer-1',
      period: '2026-06',
      freeUsed: 0,
      paidCredits: 0,
    })

    await store.saveAccount({
      customerId: 'customer-1',
      period: '2026-06',
      freeUsed: 3,
      paidCredits: 7,
    })

    await expect(store.getAccount('customer-1', '2026-07')).resolves.toMatchObject({
      customerId: 'customer-1',
      period: '2026-07',
      freeUsed: 0,
      paidCredits: 7,
    })
  })

  it('supports long multilingual export IDs beyond the legacy entity and index limits', async () => {
    const store = createStore()
    const receipt = { idempotencyKey: 'แบบ'.repeat(300), customerId: 'maker', type: 'export' }
    await expect(store.getTransaction(receipt.idempotencyKey)).resolves.toBeNull()
    await store.saveTransaction(receipt, 'fixed-size-key')
    await expect(store.getTransaction(receipt.idempotencyKey, 'fixed-size-key')).resolves.toEqual(receipt)
  })

  it('stores transactions and processed order markers', async () => {
    const store = createStore()
    const transaction = {
      idempotencyKey: 'txn-1',
      customerId: 'customer-1',
      type: 'paid-credit',
      credits: 10,
    }

    await store.saveTransaction(transaction)
    await expect(store.getTransaction('txn-1')).resolves.toEqual(transaction)

    // A public ID can equal a new internal key without exposing or overwriting
    // the old receipt stored under that exact name.
    const exportReceipt = { idempotencyKey: 'sample-package', customerId: 'maker', type: 'export' }
    await store.saveTransaction(exportReceipt, 'txn-1')
    await expect(store.getTransaction('sample-package', 'txn-1')).resolves.toEqual(exportReceipt)
    await expect(store.getTransaction('txn-1')).resolves.toEqual(transaction)
    await expect(store.getTransaction('sample-package')).resolves.toBeNull()

    await expect(store.hasProcessedOrder('order-1')).resolves.toBe(false)
    await store.markOrderProcessed('order-1')
    await expect(store.hasProcessedOrder('order-1')).resolves.toBe(true)
  })
})

function createStore() {
  const store = new DatastoreCreditStore()
  store.datastore = new FakeDatastore()
  return store
}
