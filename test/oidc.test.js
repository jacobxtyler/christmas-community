import test from 'node:test'
import assert from 'node:assert/strict'
import PouchDB from 'pouchdb'
import pouchFind from 'pouchdb-find'
import memdown from 'memdown'
import {
  addInvitedUser,
  linkOidcAccount,
  normalizeEmail,
  oidcIdentity,
  signInWithOidc,
  updateSignInEmail,
} from '../src/routes/oidc/accounts.js'

PouchDB.plugin(pouchFind)
const issuer = 'https://provider.example'
const config = { pfp: false, oidcAutoCreateUser: false }
const openRegistration = { ...config, oidcAutoCreateUser: true }
const email = 'alice@example.com'
const googleIssuer = 'https://accounts.google.com'
const googlePicture = 'https://lh3.googleusercontent.com/a/test-avatar'

function database(t) {
  const db = new PouchDB(t.name, { db: memdown })
  t.after(() => db.destroy())
  return db
}

function identity(idClaims = {}, info) {
  const claims = {
    iss: issuer,
    sub: 'subject-a',
    email,
    email_verified: true,
    ...idClaims,
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return oidcIdentity(
    claims.iss,
    info && { _json: info },
    { id: claims.sub, username: 'provider-name' },
    `header.${payload}.signature`,
  )
}

test('uses the verified email for the same subject from the provider response', () => {
  assert.equal(normalizeEmail('  ALICE@Example.com  '), email)
  for (const value of [
    null,
    {},
    '',
    'two@@example.com',
    'two words@example.com',
  ]) {
    assert.equal(normalizeEmail(value), null)
  }
  assert.equal(identity().emailVerified, true)
  for (const flag of [false, undefined, null, 1, 'true']) {
    assert.equal(identity({ email_verified: flag }).emailVerified, false)
  }
  const fromUserInfo = identity(
    { email: undefined, email_verified: undefined },
    { sub: 'subject-a', email, email_verified: true },
  )
  assert.equal(fromUserInfo.email, email)
  assert.equal(fromUserInfo.emailVerified, true)
  assert.equal(
    identity({}, { sub: 'different-subject', email, email_verified: true }),
    null,
  )
  assert.equal(
    identity({}, { sub: 'subject-a', email: 'other@example.com' })
      .emailVerified,
    false,
  )
  assert.equal(identity({}, { sub: 'subject-a', email }).emailVerified, true)
  assert.equal(
    identity({}, { sub: 'subject-a', email, email_verified: false })
      .emailVerified,
    false,
  )
})

test('claims the provisioned record once, preserving wishlist, permissions and local credentials', async (t) => {
  const db = database(t)
  const user = {
    _id: 'chosen-name',
    password: 'existing-hash',
    wishlist: [{ id: 'gift' }],
    admin: true,
    pfp: { default: 'snowman' },
    info: { shoeSize: '9' },
    oauthConnections: { other: 'keep' },
    signupToken: 'unused',
    expiry: 999,
  }
  assert.equal(await addInvitedUser(db, user, email), true)
  const linked = await signInWithOidc(
    db,
    config,
    identity({ email: ' ALICE@example.com  ' }),
  )
  assert.equal(linked._id, user._id)
  for (const key of ['password', 'wishlist', 'admin', 'pfp', 'info'])
    assert.deepEqual(linked[key], user[key])
  assert.deepEqual(linked.oauthConnections, {
    other: 'keep',
    oidc: 'subject-a',
    oidcIssuer: issuer,
  })
  assert.equal(linked.signupToken, undefined)
  assert.equal(linked.expiry, undefined)
  assert.equal(linked.oidcAutoLinkPending, undefined)
  assert.equal((await db.info()).doc_count, 1)
  assert.equal(
    (
      await signInWithOidc(
        db,
        config,
        identity({ email: undefined, email_verified: false }),
      )
    )._id,
    user._id,
  )
  assert.equal(
    await signInWithOidc(
      db,
      openRegistration,
      identity({ iss: 'https://other.example' }),
    ),
    false,
  )
  assert.equal(
    await signInWithOidc(
      db,
      openRegistration,
      identity({ sub: 'different-subject' }),
    ),
    false,
  )

  delete linked.oauthConnections.oidc
  delete linked.oauthConnections.oidcIssuer
  await db.put(linked)
  assert.equal(await signInWithOidc(db, openRegistration, identity()), false)
  assert.equal(
    (await linkOidcAccount(db, user._id, issuer, 'manual-subject'))._id,
    user._id,
  )
})

test('concurrent invites and claims keep a single owner', async (t) => {
  const db = database(t)
  const invited = await Promise.all(
    ['one', 'two'].map((_id) => addInvitedUser(db, { _id }, email)),
  )
  assert.deepEqual(invited.sort(), [false, true])
  const claimants = ['left', 'right'].map((sub) =>
    signInWithOidc(db, openRegistration, identity({ sub })),
  )
  const results = await Promise.all(claimants)
  assert.equal(results.filter(Boolean).length, 1)
  const winner = results.find(Boolean)
  assert.equal(
    (
      await signInWithOidc(
        db,
        config,
        identity({ sub: winner.oauthConnections.oidc }),
      )
    )._id,
    winner._id,
  )
  assert.equal((await db.info()).doc_count, 1)
})

test('declines ambiguous invitations, mismatches and unverified claims without creating another account', async (t) => {
  const db = database(t)
  await addInvitedUser(db, { _id: 'original' }, email)
  for (const email_verified of [false, undefined, 'true']) {
    assert.equal(
      await signInWithOidc(db, openRegistration, identity({ email_verified })),
      false,
    )
  }
  await db.put({
    _id: 'duplicate',
    oidcEmail: email,
    oidcAutoLinkPending: true,
  })
  assert.equal(await signInWithOidc(db, openRegistration, identity()), false)
  assert.equal((await db.get('original')).oauthConnections, undefined)
  assert.equal((await db.info()).doc_count, 2)
})

test('preserves subject-only links, refuses duplicates, and handles username collisions', async (t) => {
  const db = database(t)
  await db.put({ _id: 'legacy', oauthConnections: { oidc: 'subject-a' } })
  assert.equal((await signInWithOidc(db, config, identity()))._id, 'legacy')
  await addInvitedUser(db, { _id: 'provider-name' }, null)
  assert.equal(
    await linkOidcAccount(db, 'provider-name', issuer, 'subject-a'),
    false,
  )
  assert.equal(
    await signInWithOidc(db, openRegistration, identity({ sub: 'other' })),
    false,
  )
  assert.equal((await db.get('provider-name')).oauthConnections, undefined)
  await db.put({ _id: 'duplicate', oauthConnections: { oidc: 'subject-a' } })
  assert.equal(await signInWithOidc(db, openRegistration, identity()), false)
})

test('creates an unmatched account only with open registration', async (t) => {
  const db = database(t)
  assert.equal(await signInWithOidc(db, config, identity()), false)
  const user = await signInWithOidc(db, openRegistration, identity())
  assert.equal(user._id, 'provider-name')
  assert.equal(user.admin, false)
  assert.deepEqual(user.wishlist, [])
  assert.equal((await signInWithOidc(db, config, identity()))._id, user._id)
})

test('enables automatic linking for an existing password account without changing its data', async (t) => {
  const db = database(t)
  const existing = {
    _id: 'existing-account',
    password: 'existing-hash',
    admin: true,
    wishlist: [{ id: 'gift' }],
  }
  await db.put(existing)
  assert.equal(await updateSignInEmail(db, existing._id, email), 'saved')
  assert.equal(
    await signInWithOidc(db, config, identity({ email_verified: false })),
    false,
  )
  const linked = await signInWithOidc(db, config, identity())
  assert.equal(linked._id, existing._id)
  assert.equal(linked.password, existing.password)
  assert.deepEqual(linked.wishlist, existing.wishlist)
  assert.equal(linked.admin, true)
  assert.equal(
    await updateSignInEmail(db, existing._id, 'new@example.com'),
    'linked',
  )
  assert.equal(await updateSignInEmail(db, existing._id, null), 'linked')
  assert.equal((await db.get(existing._id)).oidcEmail, email)
  assert.equal((await db.info()).doc_count, 1)
})

test('shares email uniqueness with new invitations and releases a cleared email', async (t) => {
  const db = database(t)
  await db.put({ _id: 'existing-account' })
  await addInvitedUser(db, { _id: 'invited-user' }, email)
  assert.equal(
    await updateSignInEmail(db, 'existing-account', email),
    'duplicate',
  )
  const newEmail = 'new@example.com'
  assert.equal(
    await updateSignInEmail(db, 'existing-account', newEmail),
    'saved',
  )
  assert.equal(await addInvitedUser(db, { _id: 'other-user' }, newEmail), false)
  assert.equal(
    await updateSignInEmail(db, 'existing-account', newEmail),
    'saved',
  )
  assert.equal(await updateSignInEmail(db, 'existing-account', null), 'saved')
  assert.equal((await db.get('existing-account')).oidcEmail, undefined)
  assert.equal(
    (await db.get('existing-account')).oidcAutoLinkPending,
    undefined,
  )
  assert.equal(
    await signInWithOidc(db, config, identity({ email: newEmail })),
    false,
  )
  assert.equal(await addInvitedUser(db, { _id: 'other-user' }, newEmail), true)
})

test('accepts Google avatar URLs from the ID token or matching UserInfo', () => {
  assert.equal(
    identity({ iss: googleIssuer, picture: googlePicture }).picture,
    googlePicture,
  )
  assert.equal(
    identity(
      { iss: googleIssuer },
      { sub: 'subject-a', picture: googlePicture },
    ).picture,
    googlePicture,
  )
  assert.equal(identity({ picture: googlePicture }).picture, null)
  for (const picture of [
    undefined,
    'http://lh3.googleusercontent.com/a/test-avatar',
    'https://lh3.googleusercontent.com.evil.example/avatar',
    'https://lh3.googleusercontent.com:444/avatar',
    'https://user@lh3.googleusercontent.com/avatar',
  ]) {
    assert.equal(identity({ iss: googleIssuer, picture }).picture, null)
  }
})

test('imports the Google photo for provisioned and already linked accounts with default avatars', async (t) => {
  const db = database(t)
  const picturesEnabled = { ...config, pfp: true }
  const defaultPfp = { default: 'snowman.png' }
  const photo = { url: googlePicture }
  const profile = identity({ iss: googleIssuer, picture: googlePicture })
  await addInvitedUser(db, { _id: 'invited', pfp: defaultPfp }, email)
  assert.deepEqual(
    (await signInWithOidc(db, picturesEnabled, profile)).pfp,
    photo,
  )
  assert.deepEqual((await db.get('invited')).pfp, photo)

  await db.put({
    _id: 'previously-linked',
    pfp: defaultPfp,
    oauthConnections: { oidc: 'subject-b', oidcIssuer: googleIssuer },
  })
  const secondUser = identity({
    iss: googleIssuer,
    sub: 'subject-b',
    picture: googlePicture,
  })
  assert.deepEqual(
    (await signInWithOidc(db, config, secondUser)).pfp,
    defaultPfp,
  )
  assert.deepEqual(
    (await signInWithOidc(db, picturesEnabled, secondUser)).pfp,
    photo,
  )

  const custom = { file: 'uploaded.png' }
  await db.put({ ...(await db.get('previously-linked')), pfp: custom })
  assert.deepEqual(
    (await signInWithOidc(db, picturesEnabled, secondUser)).pfp,
    custom,
  )
})

test('imports the Google photo for a newly auto-created account', async (t) => {
  const db = database(t)
  const user = await signInWithOidc(
    db,
    { ...openRegistration, pfp: true },
    identity({ iss: googleIssuer, picture: googlePicture }),
  )
  assert.deepEqual(user.pfp, { url: googlePicture })
})
