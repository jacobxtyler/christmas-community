import ensurePfp from '../../utils/ensurePfp.js'

// The server owns a local PouchDB. Serialize check-and-write operations that
// enforce uniqueness across different user documents. _rev guards each write.
let pending = Promise.resolve()
/**
 * @template T
 * @param {() => Promise<T>} operation
 * @returns {Promise<T>}
 */
function withAccountWrite(operation) {
  const result = pending.then(operation)
  pending = result.then(
    () => {},
    () => {},
  )
  return result
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+$/u.test(email) ? email : null
}

function usersWithEmail(db, email) {
  return db.find({ selector: { oidcEmail: email }, limit: 2 })
}

function usersWithSubject(db, subject) {
  return db.find({ selector: { 'oauthConnections.oidc': subject }, limit: 2 })
}

async function isEmailAvailable(db, email, username) {
  const { docs } = await usersWithEmail(db, email)
  return docs.every((user) => user._id === username)
}

function setPendingEmail(user, email) {
  if (email) {
    user.oidcEmail = email
    user.oidcAutoLinkPending = true
  } else {
    delete user.oidcEmail
    delete user.oidcAutoLinkPending
  }
}

export function addInvitedUser(db, user, email) {
  return withAccountWrite(async () => {
    if (email) {
      if (!(await isEmailAvailable(db, email, null))) return false
      setPendingEmail(user, email)
    }
    await db.put(user)
    return true
  })
}

export function updateSignInEmail(db, username, email) {
  return withAccountWrite(async () => {
    const user = await db.get(username)
    if (user.oauthConnections?.oidc) return 'linked'
    if (email && !(await isEmailAvailable(db, email, username))) {
      return 'duplicate'
    }
    setPendingEmail(user, email)
    await db.put(user)
    return 'saved'
  })
}

async function saveConnection(db, user, issuer, subject) {
  user.oauthConnections = {
    ...user.oauthConnections,
    oidc: subject,
    oidcIssuer: issuer,
  }
  delete user.oidcAutoLinkPending
  if (user.signupToken) {
    delete user.signupToken
    delete user.expiry
  }
  const { rev } = await db.put(user)
  user._rev = rev
  return user
}

export function linkOidcAccount(db, username, issuer, subject) {
  return withAccountWrite(async () => {
    if (!username || typeof subject !== 'string' || !subject) return false
    const { docs } = await usersWithSubject(db, subject)
    const user = await db.get(username)
    if (docs.length || user.oauthConnections?.oidc) return false
    return saveConnection(db, user, issuer, subject)
  })
}

function googlePictureUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (
      url.protocol === 'https:' &&
      url.hostname.endsWith('.googleusercontent.com') &&
      !url.port &&
      !url.username &&
      !url.password
    ) {
      return url.href
    }
  } catch {
    return null
  }
  return null
}

function useOidcPicture(user, config, picture) {
  if (
    !config.pfp ||
    !picture ||
    (user.pfp && (!user.pfp.default || user.pfp.removed))
  )
    return false
  user.pfp = { url: picture }
  return true
}

function isGoogleIssuer(issuer) {
  return (
    issuer === 'https://accounts.google.com' || issuer === 'accounts.google.com'
  )
}

export function isGoogleLinked(user, config) {
  const connection = user.oauthConnections
  return Boolean(
    config.oidcEnabled &&
    connection?.oidc &&
    isGoogleIssuer(config.oidcIssuer) &&
    (!connection.oidcIssuer || connection.oidcIssuer === config.oidcIssuer),
  )
}

// Passport validates the ID token from the code exchange before calling us.
// Its parsed profiles omit email_verified. The full verify callback
// supplies the token and the original UserInfo JSON separately.
export function oidcIdentity(issuer, userInfoProfile, idProfile, idToken) {
  const claims = JSON.parse(
    Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'),
  )
  if (
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    claims.sub !== idProfile.id ||
    claims.iss !== issuer
  )
    return null
  const info = userInfoProfile?._json
  if (userInfoProfile && info?.sub !== claims.sub) return null
  const emailClaims = info && Object.hasOwn(info, 'email') ? info : claims
  const email = normalizeEmail(emailClaims.email)
  const verifiedByIdToken =
    !Object.hasOwn(emailClaims, 'email_verified') &&
    email === normalizeEmail(claims.email) &&
    claims.email_verified === true
  const picture = isGoogleIssuer(issuer)
    ? googlePictureUrl(info?.picture) || googlePictureUrl(claims.picture)
    : null
  return {
    issuer,
    subject: claims.sub,
    email,
    emailVerified: emailClaims.email_verified === true || verifiedByIdToken,
    picture,
    profile: { ...idProfile, ...userInfoProfile },
  }
}

export function signInWithOidc(db, config, identity) {
  return withAccountWrite(async () => {
    if (!identity) return false
    const { issuer, subject, email, emailVerified, picture, profile } = identity
    const { docs: linked } = await usersWithSubject(db, subject)
    if (linked.length) {
      if (linked.length !== 1) return false
      // Existing links predate issuer storage and belong to the configured provider.
      const [user] = linked
      const storedIssuer = user.oauthConnections.oidcIssuer
      if (storedIssuer && storedIssuer !== issuer) return false
      const pictureChanged = useOidcPicture(user, config, picture)
      if (!storedIssuer || pictureChanged) {
        user.oauthConnections.oidcIssuer = issuer
        try {
          user._rev = (await db.put(user)).rev
        } catch (err) {
          if (!storedIssuer || err.status !== 409) throw err
        }
      }
      return user
    }

    if (email) {
      const { docs } = await usersWithEmail(db, email)
      if (docs.length) {
        const [user] = docs
        if (
          docs.length !== 1 ||
          !emailVerified ||
          !user.oidcAutoLinkPending ||
          user.oauthConnections?.oidc
        )
          return false
        useOidcPicture(user, config, picture)
        return saveConnection(db, user, issuer, subject)
      }
    }

    if (!config.oidcAutoCreateUser) return false
    const username =
      profile.username ||
      profile.displayName ||
      profile.emails?.[0]?.value ||
      subject
    if (typeof username !== 'string' || !username || username.startsWith('_'))
      return false
    const user = {
      _id: username,
      username,
      admin: false,
      displayName: profile.displayName || username,
      emails: profile.emails || [],
      oauthConnections: { oidc: subject, oidcIssuer: issuer },
      createdAt: new Date().toISOString(),
      wishlist: [],
    }
    useOidcPicture(user, config, picture)
    try {
      await db.put(user)
    } catch (err) {
      if (err.status === 409) return false
      throw err
    }
    await ensurePfp(db, config, username)
    return db.get(username)
  })
}
