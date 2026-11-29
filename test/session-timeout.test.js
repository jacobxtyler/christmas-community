import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import bcrypt from 'bcrypt-nodejs'
import PouchDB from 'pouchdb'

const cookieName = 'christmas_community.connect.sid'
const maxAge = 4000

function sessionCookie(response) {
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${cookieName}=s%3A`))
  assert.ok(cookie, 'Expected a session cookie')
  const expiry = cookie.match(/Expires=([^;]+)/i)
  assert.ok(expiry, 'Expected the session cookie to expire')
  return { pair: cookie.split(';')[0], expires: Date.parse(expiry[1]) }
}

test('sign-in starts a fixed deadline for the browser and the session store', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'christmas-session-test-'))
  const secret = 'session-test-secret'
  const credentials = { username: 'admin', password: 'session-test-password' }
  const users = new PouchDB(join(dataDir, 'users'))
  const sessions = new PouchDB(join(dataDir, 'sessions'))
  const legacyId = 'legacy-session-id'

  await users.put({
    _id: credentials.username,
    password: bcrypt.hashSync(credentials.password),
    admin: true,
    wishlist: [],
  })
  await sessions.put({
    _id: legacyId,
    passport: { user: credentials.username },
    cookie: { path: '/', expires: new Date(Date.now() + 60000) },
  })
  await Promise.all([users.close(), sessions.close()])

  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const { port } = listener.address()
  listener.close()
  await once(listener, 'close')

  const child = spawn(process.execPath, ['built/index.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      DB_PREFIX: dataDir + '/',
      DB_EXPOSE_PORT: '',
      DEFAULT_FAILURE_REDIRECT: '/login',
      GUEST_PASSWORD: '',
      PFP: 'false',
      PORT: String(port),
      ROOT_URL: '/',
      SECRET: secret,
      SESSION_MAX_AGE: String(maxAge),
      UPDATE_CHECK: 'false',
    },
  })
  const closed = once(child, 'close')
  let logs = ''
  child.stdout.on('data', (chunk) => (logs += chunk))
  child.stderr.on('data', (chunk) => (logs += chunk))
  t.after(async () => {
    child.kill()
    await closed
    await rm(dataDir, { recursive: true, force: true })
  })

  async function request(path, cookie, form) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      redirect: 'manual',
      method: form ? 'POST' : 'GET',
      headers: cookie ? { Cookie: cookie } : {},
      body: form && new URLSearchParams(form),
      signal: AbortSignal.timeout(5000),
    })
    await response.arrayBuffer()
    return response
  }

  let loginPage
  for (let attempt = 0; attempt < 100 && child.exitCode == null; attempt++) {
    loginPage = await request('/login').catch(() => undefined)
    if (loginPage) break
    await delay(50)
  }
  assert.equal(
    loginPage?.status,
    200,
    `App did not start successfully.\n${logs}`,
  )
  const anonymous = sessionCookie(loginPage)
  assert.ok(anonymous.expires - Date.now() > maxAge)

  const signature = createHmac('sha256', secret)
    .update(legacyId)
    .digest('base64')
    .replace(/=+$/, '')
  const legacy = `${cookieName}=${encodeURIComponent(`s:${legacyId}.${signature}`)}`
  assert.equal(
    (await request('/logout', legacy)).headers.get('location'),
    '/login',
  )

  const beforeLogin = Date.now()
  const login = await request('/login', anonymous.pair, credentials)
  const afterLogin = Date.now()
  assert.equal(login.headers.get('location'), '/')
  const authenticated = sessionCookie(login)
  // Signing in must not keep the pre-login session ID (session fixation).
  assert.notEqual(authenticated.pair, anonymous.pair)
  assert.ok(authenticated.expires >= beforeLogin + maxAge - 999)
  assert.ok(authenticated.expires <= afterLogin + maxAge)

  await delay(1000)
  assert.equal((await request('/logout', authenticated.pair)).status, 200)
  const update = await request('/profile/info', authenticated.pair, {
    shoeSize: 'US 10',
  })
  assert.equal(update.headers.get('location'), '/profile')
  assert.equal(sessionCookie(update).expires, authenticated.expires)

  await delay(afterLogin + maxAge - Date.now() + 50)
  const replay = await request('/logout', authenticated.pair)
  assert.equal(replay.headers.get('location'), '/login')
  assert.notEqual(sessionCookie(replay).pair, authenticated.pair)

  // Signing out destroys the session, so its cookie no longer authenticates.
  const relogin = sessionCookie(
    await request('/login', sessionCookie(replay).pair, credentials),
  )
  assert.equal((await request('/logout', relogin.pair)).status, 200)
  const logout = await request('/logout', relogin.pair, {})
  assert.equal(logout.headers.get('location'), '/')
  assert.notEqual(sessionCookie(logout).pair, relogin.pair)
  const afterLogout = await request('/logout', relogin.pair)
  assert.equal(afterLogout.headers.get('location'), '/login')
})
