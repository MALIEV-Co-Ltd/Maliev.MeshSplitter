import { setTimeout as delay } from 'node:timers/promises'
import { Datastore } from '@google-cloud/datastore'

export class DatastoreCreditStore {
  constructor({ projectId, namespace } = {}) {
    this.datastore = new Datastore({ projectId, namespace })
  }

  async withTransaction(_customerId, operation) {
    for (let attempt = 0; ; attempt++) {
      const tx = this.datastore.transaction()
      try {
        await tx.run()
        const value = await operation(tx)
        await tx.commit()
        return value
      } catch (error) {
        await tx.rollback().catch(() => {})
        // ABORTED means another writer won. Re-read both the balance and
        // receipt before choosing which allowance to consume.
        if (error.code !== 10 || attempt >= 5) throw error
        await delay(10 * 2 ** attempt + Math.random() * 10)
      }
    }
  }

  async getAccount(customerId, period, client = this.datastore) {
    const key = this.#accountKey(customerId)
    const [entity] = await client.get(key)
    if (!entity) {
      const account = {
        customerId,
        period,
        freeUsed: 0,
        paidCredits: 0,
        updatedAt: new Date(),
      }
      await client.save({ key, data: account })
      return serializeAccount(account)
    }

    if (entity.period !== period) {
      const account = {
        ...entity,
        customerId,
        period,
        freeUsed: 0,
        updatedAt: new Date(),
      }
      await client.save({ key, data: account })
      return serializeAccount(account)
    }

    return serializeAccount({ ...entity, customerId })
  }

  async saveAccount(account, client = this.datastore) {
    const saved = {
      customerId: account.customerId,
      period: account.period,
      freeUsed: account.freeUsed,
      paidCredits: account.paidCredits,
      updatedAt: new Date(),
    }
    await client.save({ key: this.#accountKey(account.customerId), data: saved })
    return serializeAccount(saved)
  }

  async getTransaction(idempotencyKey, storageKey, client = this.datastore) {
    // Datastore could never have stored a legacy entity under an oversized name.
    if (!storageKey && Buffer.byteLength(idempotencyKey, 'utf8') > 1500) return null
    const [entity] = await client.get(this.#transactionKey(idempotencyKey, storageKey))
    return entity?.payload || null
  }

  async saveTransaction(transaction, storageKey, client = this.datastore) {
    await client.save({
      key: this.#transactionKey(transaction.idempotencyKey, storageKey),
      data: [
        { name: 'idempotencyKey', value: transaction.idempotencyKey, excludeFromIndexes: Boolean(storageKey) },
        { name: 'customerId', value: transaction.customerId },
        { name: 'type', value: transaction.type },
        { name: 'payload', value: transaction, excludeFromIndexes: true },
        { name: 'createdAt', value: new Date() },
      ],
    })
    return transaction
  }

  async hasProcessedOrder(orderId) {
    const [entity] = await this.datastore.get(this.#processedOrderKey(orderId))
    return Boolean(entity)
  }

  async markOrderProcessed(orderId) {
    await this.datastore.save({
      key: this.#processedOrderKey(orderId),
      data: {
        orderId,
        processedAt: new Date(),
      },
    })
  }

  async resetAccount(customerId) {
    const targetCustomerId = typeof customerId === 'string'
      ? customerId
      : customerId?.customerId
    const account = await this.getAccount(String(targetCustomerId), this.#periodFromNow())
    account.freeUsed = 0
    account.paidCredits = 0
    account.updatedAt = new Date().toISOString()
    await this.saveAccount(account)
    return account
  }

  async resetAllAccounts() {
    const [accountEntities] = await this.datastore.runQuery(this.datastore.createQuery('CreditAccount'))
    if (accountEntities.length > 0) {
      const accountKeys = accountEntities.map(entity => entity[Datastore.KEY])
      await this.datastore.delete(accountKeys)
    }
    for (const kind of ['CreditTransaction', 'ScopedCreditTransaction']) {
      const [transactionEntities] = await this.datastore.runQuery(this.datastore.createQuery(kind))
      if (transactionEntities.length > 0) {
        const transactionKeys = transactionEntities.map(entity => entity[Datastore.KEY])
        await this.datastore.delete(transactionKeys)
      }
    }
    const [orderEntities] = await this.datastore.runQuery(this.datastore.createQuery('ProcessedShopifyOrder'))
    if (orderEntities.length > 0) {
      const orderKeys = orderEntities.map(entity => entity[Datastore.KEY])
      await this.datastore.delete(orderKeys)
    }
    return { allReset: true }
  }

  #accountKey(customerId) {
    return this.datastore.key(['CreditAccount', customerId])
  }

  #transactionKey(idempotencyKey, storageKey) {
    return storageKey
      ? this.datastore.key(['ScopedCreditTransaction', storageKey])
      : this.datastore.key(['CreditTransaction', idempotencyKey])
  }

  #processedOrderKey(orderId) {
    return this.datastore.key(['ProcessedShopifyOrder', orderId])
  }

  #periodFromNow() {
    const date = new Date()
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
  }
}

function serializeAccount(account) {
  return {
    customerId: account.customerId,
    period: account.period,
    freeUsed: Number(account.freeUsed || 0),
    paidCredits: Number(account.paidCredits || 0),
    updatedAt: account.updatedAt instanceof Date ? account.updatedAt.toISOString() : account.updatedAt,
  }
}
