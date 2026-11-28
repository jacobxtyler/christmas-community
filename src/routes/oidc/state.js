import { nanoid } from 'nanoid'

const importPrefix = 'google-photo-'
const importLifetime = 10 * 60 * 1000

export function isGooglePhotoCallback(req) {
  const handle = req.query.state
  const states = req.session.oidcStates
  // The prefix only routes failures back to Profile, including after session expiry.
  return (
    (typeof handle === 'string' && handle.startsWith(importPrefix)) ||
    Boolean(
      states?.googlePhoto && (!states.login || handle !== states.login.handle),
    )
  )
}

export const oidcStateStore = {
  store(req, context, state, _meta, done) {
    const slot = state?.intent === 'google-photo' ? 'googlePhoto' : 'login'
    const handle = (slot === 'googlePhoto' ? importPrefix : '') + nanoid()
    req.session.oidcStates ??= {}
    req.session.oidcStates[slot] = {
      handle,
      context,
      state,
      issuedAt: Date.now(),
    }
    done(null, handle)
  },

  verify(req, handle, done) {
    const states = req.session.oidcStates
    const slot =
      typeof handle === 'string' && handle.startsWith(importPrefix)
        ? 'googlePhoto'
        : 'login'
    const saved = states?.[slot]
    if (saved && saved.handle === handle) {
      delete states[slot]
      if (slot === 'login' || Date.now() - saved.issuedAt < importLifetime) {
        req.isGooglePhotoImport = slot === 'googlePhoto'
        return done(null, saved.context, saved.state)
      }
    }
    done(null, false, {
      message: 'Unable to verify authorization request state.',
    })
  },
}
