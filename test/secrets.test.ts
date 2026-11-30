import assert from 'node:assert/strict'
import test from 'node:test'

class MemoryStorage {
  private data = new Map<string, string>()
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
  clear() {
    this.data.clear()
  }
}

const storage = new MemoryStorage()
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })

const {
  savePassword,
  getSavedPassword,
  hasSavedPassword,
  savedPasswordCount,
  clearSavedPasswords,
} = await import('../src/secrets.ts')

test('a saved password round-trips and is not stored as plain text', async () => {
  storage.clear()
  assert.equal(await savePassword('c1', 'p@ss-密码-123'), true)
  assert.equal(await getSavedPassword('c1'), 'p@ss-密码-123')
  assert.equal(hasSavedPassword('c1'), true)
  assert.equal(savedPasswordCount(), 1)
  const raw = storage.getItem('debuginssh.saved-passwords.v1') || ''
  assert.ok(!raw.includes('p@ss-密码-123'))
})

test('forgetting one password leaves the others', async () => {
  storage.clear()
  await savePassword('c1', 'one')
  await savePassword('c2', 'two')
  const { forgetPassword } = await import('../src/secrets.ts')
  forgetPassword('c1')
  assert.equal(await getSavedPassword('c1'), null)
  assert.equal(await getSavedPassword('c2'), 'two')
})

test('clear removes both the records and the local key', async () => {
  storage.clear()
  await savePassword('c1', 'one')
  clearSavedPasswords()
  assert.equal(savedPasswordCount(), 0)
  assert.equal(storage.getItem('debuginssh.vault-key.v1'), null)
})

test('a damaged record is forgotten instead of throwing', async () => {
  storage.clear()
  await savePassword('c1', 'one')
  const record = JSON.parse(storage.getItem('debuginssh.saved-passwords.v1')!)
  record.c1.data = 'AAAA'
  storage.setItem('debuginssh.saved-passwords.v1', JSON.stringify(record))
  assert.equal(await getSavedPassword('c1'), null)
  assert.equal(hasSavedPassword('c1'), false)
})
