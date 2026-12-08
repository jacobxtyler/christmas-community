import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import bcrypt from 'bcrypt-nodejs'
import { JSDOM } from 'jsdom'
import PouchDB from 'pouchdb'

const base = '/christmas/'
const password = 'pledges-test-password'
const guestPassword = 'pledges-test-guest'
const member = 'member #1'

function item(id, name, extra = {}) {
  return { id, name, note: '', addedBy: extra.owner, ...extra }
}

function seedUsers(lists) {
  const hash = bcrypt.hashSync(password)
  // Seed a picture so the server's startup ensurePfp pass has nothing to
  // write. Otherwise it races with the test's own writes and causes conflicts.
  const pfp = { default: '1.jpg' }
  return [
    { _id: 'admin', admin: true, password: hash, pfp, wishlist: [] },
    { _id: member, password: hash, pfp, wishlist: lists[member] ?? [] },
    { _id: 'bob', password: hash, pfp, wishlist: lists.bob ?? [] },
    { _id: 'carol', password: hash, pfp, wishlist: lists.carol ?? [] },
    { _id: 'dave', password: hash, pfp, wishlist: lists.dave ?? [] },
  ]
}

async function fixture(t, lists) {
  const directory = await mkdtemp(join(tmpdir(), 'christmas-pledges-'))
  const seed = new PouchDB(join(directory, 'users'))
  await seed.bulkDocs(seedUsers(lists))
  await seed.close()

  const portReservation = createServer()
  portReservation.listen(0, '127.0.0.1')
  await once(portReservation, 'listening')
  const origin = 'http://127.0.0.1:' + portReservation.address().port
  portReservation.close()
  await once(portReservation, 'close')

  const child = spawn(process.execPath, ['built/index.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      DB_PREFIX: directory + '/',
      DB_EXPOSE_PORT: '',
      DEFAULT_FAILURE_REDIRECT: '/login',
      GUEST_PASSWORD: guestPassword,
      LANGUAGE: 'en-us',
      PORT: new URL(origin).port,
      ROOT_URL: origin + base,
      SECRET: 'pledges-test-session-secret',
      SESSION_MAX_AGE: '60000',
      UPDATE_CHECK: 'false',
    },
  })
  const closed = once(child, 'close')
  t.after(async () => {
    child.kill()
    await closed
    await rm(directory, { recursive: true, force: true })
  })
  let logs = ''
  child.stdout.on('data', (chunk) => (logs += chunk))
  child.stderr.on('data', (chunk) => (logs += chunk))

  function browser() {
    const cookies = new Map()
    async function request(path, form) {
      const response = await fetch(new URL(path, origin + base), {
        redirect: 'manual',
        method: form ? 'POST' : 'GET',
        headers: {
          Cookie: [...cookies]
            .map(([key, value]) => key + '=' + value)
            .join('; '),
        },
        body: form && new URLSearchParams(form),
        signal: AbortSignal.timeout(5000),
      })
      for (const cookie of response.headers.getSetCookie()) {
        if (!cookie.includes('; Path=/;')) continue
        const pair = cookie.split(';')[0]
        const equals = pair.indexOf('=')
        cookies.set(pair.slice(0, equals), pair.slice(equals + 1))
      }
      return {
        status: response.status,
        location: response.headers.get('location'),
        body: Buffer.from(await response.arrayBuffer()),
      }
    }
    return {
      request,
      async page(path) {
        const response = await request(path)
        assert.equal(response.status, 200, response.body.toString())
        return new JSDOM(response.body.toString(), {
          url: new URL(path, origin + base).href,
        }).window.document
      },
      async login(username) {
        const response = await request('login', { username, password })
        assert.equal(response.status, 302, response.body.toString())
        assert.equal(response.location, base)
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

  async function as(username) {
    const b = browser()
    await b.login(username)
    return b
  }
  return { browser, as }
}

const enc = encodeURIComponent
const purchasedPath = (user, id) => `pledges/${enc(user)}/${id}/purchased`
const unpledgePath = (user, id) => `pledges/${enc(user)}/${id}/unpledge`
const dismissPath = (user, id) => `pledges/removed/${enc(user)}/${id}/dismiss`

function text(page) {
  return page.body.textContent
}

function purchasedForm(page, user, id) {
  return page.querySelector(`form[action="${base}${purchasedPath(user, id)}"]`)
}

function isChecked(page, user, id) {
  const form = purchasedForm(page, user, id)
  assert.ok(form, `no purchased form for ${user}/${id}`)
  const box = form.querySelector('input[type=checkbox]')
  assert.ok(box, 'no checkbox')
  return box.checked
}

function summary(page) {
  return text(page)
    .match(/(\d+) of (\d+) purchased/)
    ?.slice(1, 3)
    .join('/')
}

function standardLists() {
  return {
    bob: [
      item('b1', 'Bob Mine Pledged', { owner: 'bob', pledgedBy: member }),
      item('b2', 'Bob Other Pledged', { owner: 'bob', pledgedBy: 'carol' }),
      item('b3', 'Bob Unpledged', { owner: 'bob' }),
    ],
    carol: [
      item('c1', 'Carol Mine Pledged', { owner: 'carol', pledgedBy: member }),
    ],
    dave: [
      item('d1', 'Dave Other Pledged', { owner: 'dave', pledgedBy: 'bob' }),
    ],
  }
}

test('pledges page lists only the viewer pledges, grouped by recipient', async (t) => {
  const { as } = await fixture(t, standardLists())
  const user = await as(member)
  const page = await user.page('pledges')
  assert.match(page.title, /My Pledges/)
  const body = text(page)
  assert.ok(body.includes('For bob'))
  assert.ok(body.includes('For carol'))
  assert.ok(!body.includes('For dave'))
  assert.ok(body.includes('Bob Mine Pledged'))
  assert.ok(body.includes('Carol Mine Pledged'))
  assert.ok(!body.includes('Bob Other Pledged'))
  assert.ok(!body.includes('Bob Unpledged'))
  assert.ok(!body.includes('Dave Other Pledged'))
  assert.ok(
    body.indexOf('For bob') < body.indexOf('Bob Mine Pledged') &&
      body.indexOf('Bob Mine Pledged') < body.indexOf('For carol') &&
      body.indexOf('For carol') < body.indexOf('Carol Mine Pledged'),
  )
  assert.equal(summary(page), '0/2')
  assert.ok(
    page.querySelector(`a[href="${base}pledges"]`),
    'navbar link to My Pledges',
  )
  assert.ok(body.includes('My Pledges'))

  const empty = await (await as('admin')).page('pledges')
  assert.match(text(empty), /You haven't pledged for anything yet\./)
})

test('marking purchased persists and unchecking clears it', async (t) => {
  const { as } = await fixture(t, standardLists())
  const user = await as(member)
  let response = await user.request(purchasedPath('bob', 'b1'), {
    purchased: 'true',
  })
  assert.equal(response.status, 302)
  assert.equal(response.location, base + 'pledges')
  let page = await user.page('pledges')
  assert.equal(isChecked(page, 'bob', 'b1'), true)
  assert.equal(isChecked(page, 'carol', 'c1'), false)
  assert.equal(summary(page), '1/2')

  response = await user.request(purchasedPath('bob', 'b1'), {})
  assert.equal(response.location, base + 'pledges')
  page = await user.page('pledges')
  assert.equal(isChecked(page, 'bob', 'b1'), false)
  assert.equal(summary(page), '0/2')

  await user.request(purchasedPath('carol', 'c1'), { purchased: 'true' })
  await user.request(purchasedPath('carol', 'c1'), { purchased: 'false' })
  page = await user.page('pledges')
  assert.equal(isChecked(page, 'carol', 'c1'), false)
  assert.equal(summary(page), '0/2')
})

test('only the pledger can mark an item purchased', async (t) => {
  const { as } = await fixture(t, standardLists())
  const user = await as(member)
  const bob = await as('bob')

  // Pledged by someone else (carol)
  let response = await user.request(purchasedPath('bob', 'b2'), {
    purchased: 'true',
  })
  assert.equal(response.status, 302)
  assert.equal(response.location, base + 'pledges')
  let page = await user.page('pledges')
  assert.match(text(page), /You can only mark items you pledged for\./)
  assert.equal(summary(page), '0/2')

  // Unpledged item
  await user.request(purchasedPath('bob', 'b3'), { purchased: 'true' })
  page = await user.page('pledges')
  assert.match(text(page), /You can only mark items you pledged for\./)
  assert.ok(!text(page).includes('Bob Unpledged'))

  // The carol pledge is still unpurchased from carol's point of view
  const carol = await as('carol')
  page = await carol.page('pledges')
  assert.equal(isChecked(page, 'bob', 'b2'), false)
  assert.equal(summary(page), '0/1')
  assert.ok(bob)

  // The recipient cannot mark it either
  await bob.request(purchasedPath('bob', 'b1'), { purchased: 'true' })
  page = await user.page('pledges')
  assert.equal(isChecked(page, 'bob', 'b1'), false)
})

test('unpledging from the pledges page clears purchased', async (t) => {
  const { as } = await fixture(t, standardLists())
  const user = await as(member)
  await user.request(purchasedPath('bob', 'b1'), { purchased: 'true' })

  // Someone else cannot unpledge it
  const carol = await as('carol')
  await carol.request(unpledgePath('bob', 'b1'), {})
  assert.equal(isChecked(await user.page('pledges'), 'bob', 'b1'), true)

  const response = await user.request(unpledgePath('bob', 'b1'), {})
  assert.equal(response.status, 302)
  assert.equal(response.location, base + 'pledges')
  let page = await user.page('pledges')
  assert.ok(!text(page).includes('Bob Mine Pledged'))
  assert.equal(summary(page), '0/1')

  const wishlist = await user.page('wishlist/bob')
  assert.ok(wishlist.body.textContent.includes('Bob Mine Pledged'))
  await user.request('wishlist/bob/pledge/b1', {})
  page = await user.page('pledges')
  assert.ok(text(page).includes('Bob Mine Pledged'))
  assert.equal(isChecked(page, 'bob', 'b1'), false)
  assert.equal(summary(page), '0/2')
})

test('the recipient never sees purchased state or the pledger name', async (t) => {
  const lists = standardLists()
  lists.bob[0].purchased = true
  const { as } = await fixture(t, lists)
  const bob = await as('bob')
  const page = await bob.page('wishlist/bob')
  assert.ok(text(page).includes('Bob Mine Pledged'))
  assert.ok(!/purchased/i.test(text(page)), 'mentions purchased')
  assert.ok(!text(page).includes(member), 'mentions pledger')
  assert.ok(!page.documentElement.outerHTML.includes('data-confirm'))
})

test('removed pledged items leave a dismissable tombstone', async (t) => {
  const lists = standardLists()
  lists.bob[0].purchased = true
  const { as } = await fixture(t, lists)
  const user = await as(member)
  const bob = await as('bob')

  const response = await bob.request('wishlist/bob/remove/b1', {})
  assert.equal(response.status, 302)
  let page = await user.page('pledges')
  const body = text(page)
  assert.ok(body.includes('Bob Mine Pledged'))
  assert.ok(body.includes('Removed from list'))
  assert.ok(body.indexOf('For bob') < body.indexOf('Removed from list'))
  assert.equal(purchasedForm(page, 'bob', 'b1'), null)
  assert.equal(summary(page), '0/1')
  const dismiss = page.querySelector(
    `form[action="${base}${dismissPath('bob', 'b1')}"]`,
  )
  assert.ok(dismiss, 'dismiss form')
  assert.equal(dismiss.method, 'post')

  const result = await user.request(dismissPath('bob', 'b1'), {})
  assert.equal(result.status, 302)
  assert.equal(result.location, base + 'pledges')
  page = await user.page('pledges')
  assert.ok(!text(page).includes('Removed from list'))
  assert.ok(!text(page).includes('Bob Mine Pledged'))
})

test('removing an item you added yourself leaves no tombstone', async (t) => {
  const lists = {
    bob: [
      item('b1', 'Self Added', { addedBy: member, pledgedBy: member }),
      item('b2', 'Bob Kept', { addedBy: 'bob', pledgedBy: member }),
    ],
  }
  const { as } = await fixture(t, lists)
  const user = await as(member)
  const response = await user.request('wishlist/bob/remove/b1', {})
  assert.equal(response.status, 302)
  const page = await user.page('pledges')
  assert.ok(!text(page).includes('Self Added'))
  assert.ok(!text(page).includes('Removed from list'))
  assert.ok(text(page).includes('Bob Kept'))
})

test('guests and logged-out visitors are redirected', async (t) => {
  const { browser } = await fixture(t, standardLists())
  const out = browser()
  const guest = browser()
  await guest.request('wishlist?pw=' + guestPassword)
  for (const visitor of [out, guest]) {
    for (const [path, form] of [
      ['pledges'],
      [purchasedPath('bob', 'b1'), { purchased: 'true' }],
      [unpledgePath('bob', 'b1'), {}],
      [dismissPath('bob', 'b1'), {}],
    ]) {
      const response = await visitor.request(path, form)
      assert.equal(response.status, 302, path)
      assert.match(response.location, /login/, path)
    }
  }
  const user = await (async () => {
    const b = browser()
    await b.login(member)
    return b
  })()
  assert.equal(isChecked(await user.page('pledges'), 'bob', 'b1'), false)
})

test('wishlist unpledge form confirms only when purchased', async (t) => {
  const lists = standardLists()
  lists.bob[0].purchased = true
  lists.bob[2].pledgedBy = member
  const { as } = await fixture(t, lists)
  const user = await as(member)
  const page = await user.page('wishlist/bob')
  const forms = (id) => [
    ...page.querySelectorAll(`form[action$="/wishlist/bob/unpledge/${id}"]`),
  ]
  assert.ok(forms('b1').length > 0)
  assert.ok(forms('b3').length > 0)
  for (const form of forms('b1')) assert.ok(form.hasAttribute('data-confirm'))
  for (const form of forms('b3')) assert.ok(!form.hasAttribute('data-confirm'))
})
