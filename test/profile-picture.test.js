import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import bcrypt from 'bcrypt-nodejs'
import { JSDOM } from 'jsdom'
import PouchDB from 'pouchdb'
import { oidcStateStore } from '../src/routes/oidc/state.js'

const base = '/christmas/'
const issuer = 'https://accounts.google.com'
const photoUrl = 'https://lh3.googleusercontent.com/a/new-picture'
const defaultImage = base + 'img/default-pfps/'
const uploadImage = base + 'uploads/'
const password = 'picture-test-password'
const member = 'member #1'
const target = encodeURIComponent(member)
const profile = 'profile'
const edit = 'admin-settings/edit/' + target
const upload = 'profile/upload-pfp'
const remove = 'profile/remove-pfp'
const importPhoto = 'profile/import-google-photo'
const adminUpload = 'admin-settings/edit/upload-pfp/' + target
const adminRemove = 'admin-settings/edit/remove-pfp/' + target
const png = await readFile('src/static/img/default-pfps/5.png')
const jpeg = await readFile('src/static/img/default-pfps/1.jpg')

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

async function fixture(t, { pictures = true } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'christmas-picture-'))
  const seed = new PouchDB(join(directory, 'users'))
  const hash = bcrypt.hashSync(password)
  await seed.bulkDocs([
    { _id: 'admin', admin: true, password: hash, wishlist: [] },
    {
      _id: member,
      password: hash,
      wishlist: [],
      pfp: { url: 'https://lh3.googleusercontent.com/a/original' },
      oauthConnections: { oidc: 'member-google', oidcIssuer: issuer },
    },
    {
      _id: 'write-error',
      wishlist: [],
      pfp: { file: 'existing.png' },
    },
  ])
  await seed.close()
  const preload = join(directory, 'picture-write-error.mjs')
  await writeFile(
    preload,
    `
    import ${JSON.stringify(new URL('../built/env.js', import.meta.url))}
    import cc from ${JSON.stringify(new URL('../built/CC.js', import.meta.url))}
    const put = cc.usersDb.put.bind(cc.usersDb)
    cc.usersDb.put = (user, ...args) => user._id === 'write-error'
      ? Promise.reject(new Error('Simulated failed write'))
      : put(user, ...args)
  `,
  )

  const callbacks = new Map()
  const provider = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const params = new URLSearchParams(body)
    const code = params.get('code')
    if (!callbacks.has(code)) return res.writeHead(400).end()
    const claims = callbacks.get(code)
    callbacks.delete(code)
    const now = Math.floor(Date.now() / 1000)
    const payload = Buffer.from(
      JSON.stringify({
        iss: issuer,
        aud: 'picture-test-client',
        iat: now,
        exp: now + 60,
        sub: 'member-google',
        picture: photoUrl,
        ...claims,
      }),
    ).toString('base64url')
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        access_token: code,
        id_token: 'header.' + payload + '.signature',
      }),
    )
  })
  const providerOrigin = await listen(provider)
  const portReservation = createServer()
  const origin = await listen(portReservation)
  portReservation.close()
  await once(portReservation, 'close')
  const child = spawn(
    process.execPath,
    ['--import', preload, 'built/index.js'],
    {
      cwd: new URL('..', import.meta.url),
      env: {
        ...process.env,
        DB_PREFIX: directory + '/',
        DB_EXPOSE_PORT: '',
        DEFAULT_FAILURE_REDIRECT: '/login',
        GUEST_PASSWORD: 'picture-test-guest',
        LANGUAGE: 'en-us',
        OIDC_AUTHORIZATION_URL: providerOrigin + '/authorize',
        OIDC_AUTO_CREATE_USER: 'false',
        OIDC_CLIENT_ID: 'picture-test-client',
        OIDC_CLIENT_SECRET: 'picture-test-secret',
        OIDC_ISSUER: issuer,
        OIDC_TOKEN_URL: providerOrigin + '/token',
        OIDC_USERINFO_URL: '',
        PFP: String(pictures),
        PORT: new URL(origin).port,
        ROOT_URL: origin + base,
        SECRET: 'picture-test-session-secret',
        SESSION_MAX_AGE: '60000',
        UPDATE_CHECK: 'false',
        UPLOAD_PFP_MAX_SIZE: '0.25',
      },
    },
  )
  const closed = once(child, 'close')
  t.after(async () => {
    child.kill()
    await closed
    provider.closeAllConnections()
    await new Promise((resolve) => provider.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  let logs = ''
  child.stdout.on('data', (chunk) => (logs += chunk))
  child.stderr.on('data', (chunk) => (logs += chunk))

  function browser() {
    const cookies = new Map()
    let expires
    async function request(path, form) {
      const response = await fetch(new URL(path, origin + base), {
        redirect: 'manual',
        method: form ? 'POST' : 'GET',
        headers: {
          Cookie: [...cookies]
            .map(([key, value]) => key + '=' + value)
            .join('; '),
        },
        body:
          form && (form instanceof FormData ? form : new URLSearchParams(form)),
        signal: AbortSignal.timeout(5000),
      })
      for (const cookie of response.headers.getSetCookie()) {
        if (!cookie.includes('; Path=/;')) continue
        const pair = cookie.split(';')[0]
        const equals = pair.indexOf('=')
        cookies.set(pair.slice(0, equals), pair.slice(equals + 1))
        if (pair.startsWith('christmas_community.connect.sid=s%3A')) {
          expires = cookie.match(/Expires=([^;]+)/i)?.[1]
        }
      }
      return {
        status: response.status,
        location: response.headers.get('location'),
        body: Buffer.from(await response.arrayBuffer()),
      }
    }

    return {
      request,
      get expires() {
        return expires
      },
      get session() {
        return cookies.get('christmas_community.connect.sid')
      },
      async page(path) {
        const response = await request(path)
        assert.equal(response.status, 200, response.body.toString())
        // JSDOM leaves scripts disabled. Submit the actual HTML forms below.
        return new JSDOM(response.body.toString(), {
          url: new URL(path, origin + base).href,
        }).window.document
      },
      async login(username) {
        redirect(await request('login', { username, password }), '')
      },
    }
  }

  const probe = browser()
  let ready
  for (let attempt = 0; attempt < 100 && child.exitCode == null; attempt++) {
    ready = await probe.request('login').catch(() => null)
    if (ready?.status === 200) break
    await delay(50)
  }
  assert.equal(ready?.status, 200, logs)
  const uploads = join(directory, 'uploads')
  await writeFile(join(uploads, 'existing.png'), png)
  return {
    browser,
    uploads,
    async complete(browser, state, claims) {
      const code = crypto.randomUUID()
      callbacks.set(code, claims)
      return browser.request(
        'auth/oidc/redirect?' + new URLSearchParams({ code, state }),
      )
    },
    callbackUrl: origin + base + 'auth/oidc/redirect',
  }
}

function redirect(response, path) {
  assert.equal(response.status, 302, response.body.toString())
  assert.equal(response.location, base + path)
}

function picture(page) {
  return page.querySelector('img[alt="Profile picture"]')?.getAttribute('src')
}

function formAt(page, path) {
  return page.querySelector(`form[action="${base + path}"]`)
}

function submit(browser, page, path, file) {
  const form = formAt(page, path)
  assert.equal(form?.method, 'post')
  const token = form.querySelector('input[name="pictureToken"]').value
  assert.ok(token)
  if (!file) return browser.request(form.action, { pictureToken: token })
  assert.equal(form.enctype, 'multipart/form-data')
  const data = new FormData()
  data.set('pictureToken', token)
  data.set(
    form.querySelector('input[type=file]').name,
    new Blob([file.bytes], { type: file.type }),
    file.name,
  )
  return browser.request(form.action, data)
}

const pngFile = { bytes: png, type: 'image/png', name: 'picture.png' }
const jpegFile = { bytes: jpeg, type: 'image/jpeg', name: 'picture.jpg' }

test('profile and admin picture forms write to the correct account under a subpath without scripts', async (t) => {
  const { browser, uploads } = await fixture(t)
  const self = browser()
  const admin = browser()
  const guest = browser()
  await self.login(member)
  await admin.login('admin')
  await guest.request('wishlist?pw=picture-test-guest')

  redirect(await guest.request(remove, { pictureToken: 'fake' }), 'login')
  redirect(await guest.request(upload, { pictureToken: 'fake' }), 'login')
  redirect(await guest.request(adminRemove, { pictureToken: 'fake' }), 'login')
  redirect(await guest.request(adminUpload, { pictureToken: 'fake' }), 'login')
  redirect(await guest.request(importPhoto, { pictureToken: 'fake' }), 'login')
  assert.equal((await self.request(adminUpload, {})).status, 403)
  assert.equal((await self.request(adminRemove, {})).status, 403)
  assert.equal((await self.request(remove, {})).status, 403)
  assert.equal((await self.request(upload, {})).status, 403)
  assert.equal((await self.request(importPhoto, {})).status, 403)
  assert.equal((await admin.request(adminRemove, {})).status, 403)

  let page = await self.page(profile)
  redirect(await submit(self, page, upload, pngFile), profile)
  page = await self.page(profile)
  const first = picture(page)
  assert.ok(first.startsWith(uploadImage))
  assert.deepEqual((await self.request(first)).body, png)
  redirect(
    await submit(self, page, upload, {
      ...pngFile,
      name: 'picture.pngx',
    }),
    profile,
  )
  assert.match(
    (await self.page(profile)).body.textContent,
    /formats are allowed/,
  )
  redirect(
    await submit(self, page, upload, {
      ...pngFile,
      bytes: Buffer.alloc(256 * 1024 + 1),
    }),
    profile,
  )
  assert.match(
    (await self.page(profile)).body.textContent,
    /maximum allowed size of 0.25 MB/,
  )
  assert.equal(picture(await self.page(profile)), first)

  redirect(await submit(self, page, upload, jpegFile), profile)
  page = await self.page(profile)
  const second = picture(page)
  assert.notEqual(first, second)
  assert.deepEqual((await self.request(second)).body, jpeg)
  assert.equal((await self.request(first)).status, 404)
  redirect(await submit(self, page, remove), profile)
  const snowman = picture(await self.page(profile))
  assert.ok(snowman.startsWith(defaultImage))
  assert.equal((await self.request(second)).status, 404)
  assert.equal(formAt(await self.page(profile), remove), null)
  redirect(await submit(self, page, remove), profile)
  assert.equal(picture(await self.page(profile)), snowman)

  const adminPicture = picture(await admin.page(profile))
  const adminSettings = await admin.page('admin-settings')
  const editLink = adminSettings.getElementById(member).querySelector('a')
  assert.equal(editLink.getAttribute('href'), base + edit)
  page = await admin.page(editLink.href)
  assert.equal(picture(page), snowman)
  assert.equal(formAt(page, importPhoto), null)
  redirect(await submit(admin, page, adminUpload, pngFile), edit)
  page = await admin.page(edit)
  const targetUpload = picture(page)
  assert.equal(picture(await self.page(profile)), targetUpload)
  redirect(await submit(admin, page, adminUpload, jpegFile), edit)
  page = await admin.page(edit)
  const targetReplacement = picture(page)
  assert.notEqual(targetReplacement, targetUpload)
  assert.equal((await admin.request(targetUpload)).status, 404)
  redirect(await submit(admin, page, adminRemove), edit)
  assert.ok(picture(await admin.page(edit)).startsWith(defaultImage))
  assert.equal((await admin.request(targetReplacement)).status, 404)
  assert.equal(picture(await admin.page(profile)), adminPicture)

  const failingEdit = 'admin-settings/edit/write-error'
  const failing = await admin.page(failingEdit)
  redirect(
    await submit(
      admin,
      failing,
      'admin-settings/edit/upload-pfp/write-error',
      pngFile,
    ),
    failingEdit,
  )
  assert.match(
    (await admin.page(failingEdit)).body.textContent,
    /Failed to upload profile picture/,
  )
  redirect(
    await submit(admin, failing, 'admin-settings/edit/remove-pfp/write-error'),
    failingEdit,
  )
  assert.match(
    (await admin.page(failingEdit)).body.textContent,
    /Failed to remove profile picture/,
  )
  assert.equal(
    picture(await admin.page(failingEdit)),
    uploadImage + 'existing.png',
  )
  assert.deepEqual(await readdir(uploads), ['existing.png'])
})

test('disabled pictures hide both sets of forms and reject all picture writes', async (t) => {
  const { browser } = await fixture(t, { pictures: false })
  const user = browser()
  await user.login('admin')
  for (const [path, actions] of [
    [profile, [upload, remove, importPhoto]],
    [edit, [adminUpload, adminRemove]],
  ]) {
    const page = await user.page(path)
    assert.equal(picture(page), undefined)
    for (const action of actions) {
      assert.equal(formAt(page, action), null)
      assert.equal((await user.request(action, {})).status, 403)
    }
  }
})

test('Google photo import shares the sign-in callback and preserves the account and deadline', async (t) => {
  const { browser, complete, callbackUrl } = await fixture(t)
  const self = browser()
  await self.login(member)
  redirect(await submit(self, await self.page(profile), remove), profile)
  const snowman = picture(await self.page(profile))
  assert.ok(snowman.startsWith(defaultImage))
  await self.request('logout', {})
  const login = new URL((await self.request('auth/oidc')).location)
  assert.equal(login.searchParams.get('redirect_uri'), callbackUrl)
  redirect(await complete(self, login.searchParams.get('state')), '')
  // Leave a different wall-clock second before doing the import so a new deadline is observable.
  await delay(1100)
  const session = self.session
  const deadline = self.expires
  assert.ok(deadline)
  assert.equal(picture(await self.page(profile)), snowman)

  async function start() {
    const page = await self.page(profile)
    assert.match(formAt(page, importPhoto).textContent, /Use Google photo/)
    const response = await submit(self, page, importPhoto)
    assert.equal(response.status, 302)
    const url = new URL(response.location)
    assert.equal(url.searchParams.get('redirect_uri'), callbackUrl)
    return url.searchParams.get('state')
  }
  async function shows(message, expected = snowman) {
    const page = await self.page(profile)
    assert.match(page.body.textContent, message)
    assert.equal(picture(page), expected)
    assert.equal(self.session, session)
    assert.equal(self.expires, deadline)
  }

  let state = await start()
  redirect(
    await self.request(
      'auth/oidc/redirect?' +
        new URLSearchParams({
          state,
          error: 'access_denied',
        }),
    ),
    profile,
  )
  await shows(/import was cancelled/)
  redirect(await complete(self, state), profile)
  await shows(/expired or could not be verified/)

  state = await start()
  redirect(await complete(self, state + 'invalid'), profile)
  await shows(/expired or could not be verified/)
  redirect(await complete(self, state, { sub: 'another-account' }), profile)
  await shows(/Google account linked to your profile/)
  redirect(await complete(self, await start(), { picture: null }), profile)
  await shows(/did not provide a usable profile photo/)

  redirect(await complete(self, await start()), profile)
  await shows(/Google photo imported/, photoUrl)
  assert.ok(formAt(await self.page(profile), remove))

  state = await start()
  redirect(
    await submit(self, await self.page(profile), upload, pngFile),
    profile,
  )
  const newUpload = picture(await self.page(profile))
  redirect(await complete(self, state), profile)
  await shows(/picture changed during import/, newUpload)

  redirect(await complete(self, await start()), profile)
  await shows(/Google photo imported/, photoUrl)
  assert.equal((await self.request(newUpload)).status, 404)
  assert.equal(
    (await self.page(profile)).querySelector('.box .is-size-3').textContent,
    member,
  )

  state = await start()
  await self.request('logout', {})
  await self.login('admin')
  redirect(await complete(self, state), profile)
  const adminPage = await self.page(profile)
  assert.match(adminPage.body.textContent, /expired or could not be verified/)
  assert.ok(picture(adminPage).startsWith(defaultImage))
  assert.equal(picture(await self.page(edit)), photoUrl)
})

test('the Passport state store rejects an expired import before exchanging the code', () => {
  const req = { session: {} }
  oidcStateStore.store(
    req,
    {},
    { intent: 'google-photo', userId: member },
    {},
    (_error, handle) => {
      req.session.oidcStates.googlePhoto.issuedAt = Date.now() - 10 * 60 * 1000
      oidcStateStore.verify(req, handle, (error, context) => {
        assert.equal(error, null)
        assert.equal(context, false)
        assert.equal(req.isGooglePhotoImport, undefined)
      })
      assert.equal(req.session.oidcStates.googlePhoto, undefined)
    },
  )
})
