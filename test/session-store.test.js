import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import PouchDB from 'pouchdb'
import SessionStore from '../built/sessionStore.js'

// The parent store commits cached sessions on a timer. Disable the timer so
// the test can run one commit at a precise moment.
class TestStore extends SessionStore {
  _timers() {}
}

function promisify(fn) {
  return new Promise((resolve, reject) =>
    fn((err, value) => (err ? reject(err) : resolve(value))),
  )
}

test('a session update made while a commit is in flight is kept', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cc-session-store-'))
  const store = new TestStore(new PouchDB(join(dir, 'sessions')))
  t.after(async () => {
    await store.pouch.close()
    await rm(dir, { recursive: true, force: true })
  })

  const sid = 'session-1'
  await promisify((done) => store.set(sid, { cookie: {}, step: 'one' }, done))

  // Same as the parent's commit(): write the cached session to PouchDB.
  const cached = store.sessions[sid]
  cached.$dirty = false
  const commit = store.pouch.put(cached)

  // A request updates the session before the commit's change event arrives.
  await promisify((done) => store.set(sid, { cookie: {}, step: 'two' }, done))
  await commit
  await delay(200) // let the change feed deliver the committed snapshot

  const session = await promisify((done) => store.get(sid, done))
  assert.equal(session.step, 'two')
})
