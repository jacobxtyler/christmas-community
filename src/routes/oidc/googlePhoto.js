import { isDeepStrictEqual } from 'node:util'
import passport from 'passport'
import { isGoogleLinked } from './accounts.js'
import { oidcStateStore } from './state.js'
import { saveProfilePicture } from '../../utils/profilePicture.js'

export function startGooglePhotoImport(config) {
  return (req, res, next) => {
    if (!isGoogleLinked(req.user, config)) {
      req.flash('error', _CC.lang('PROFILE_PFP_GOOGLE_ACCOUNT'))
      return res.redirect('/profile')
    }
    passport.authenticate('oidc-login', {
      scope: ['profile'],
      prompt: 'select_account',
      state: {
        intent: 'google-photo',
        userId: req.user._id,
        picture: req.user.pfp,
        version: req.user.pfpVersion,
      },
    })(req, res, next)
  }
}

export function finishGooglePhotoImport(db, config, req, res, next) {
  function finish(key, type = 'error') {
    req.flash(type, _CC.lang(key))
    res.redirect('/profile')
  }

  function sameSession(state) {
    return (
      state?.intent === 'google-photo' &&
      req.isAuthenticated() &&
      req.user._id === state.userId &&
      Date.now() < req.session.authExpiresAt
    )
  }

  // Passport handles provider errors before calling its state store.
  if (
    req.query.error ||
    typeof req.query.code !== 'string' ||
    !req.query.code
  ) {
    return oidcStateStore.verify(
      req,
      req.query.state,
      (_error, context, state) => {
        if (!context || !sameSession(state))
          return finish('PROFILE_PFP_GOOGLE_STATE')
        const key =
          req.query.error === 'access_denied'
            ? 'PROFILE_PFP_GOOGLE_CANCELLED'
            : 'PROFILE_PFP_GOOGLE_ERROR'
        finish(key)
      },
    )
  }

  return passport.authenticate('oidc-login', async (error, identity, info) => {
    if (!req.isGooglePhotoImport) return finish('PROFILE_PFP_GOOGLE_STATE')
    if (error) {
      console.error(error)
      return finish('PROFILE_PFP_GOOGLE_ERROR')
    }
    if (!identity) return finish('PROFILE_PFP_GOOGLE_ERROR')
    const state = info.state
    if (!sameSession(state)) return finish('PROFILE_PFP_GOOGLE_STATE')
    if (!config.pfp) return finish('PROFILE_SAVE_PFP_DISABLED')

    function pictureChanged(user) {
      return (
        user.pfpVersion !== state.version ||
        !isDeepStrictEqual(user.pfp, state.picture)
      )
    }

    try {
      const user = await db.get(state.userId)
      if (
        !isGoogleLinked(user, config) ||
        (user.oauthConnections.oidcIssuer || config.oidcIssuer) !==
          identity.issuer ||
        user.oauthConnections.oidc !== identity.subject
      ) {
        return finish('PROFILE_PFP_GOOGLE_ACCOUNT')
      }
      if (pictureChanged(user)) return finish('PROFILE_PFP_GOOGLE_CHANGED')
      if (!identity.picture) return finish('PROFILE_PFP_GOOGLE_MISSING')

      try {
        await saveProfilePicture(db, user, { url: identity.picture })
      } catch (error) {
        if (error.status === 409 && pictureChanged(await db.get(state.userId)))
          return finish('PROFILE_PFP_GOOGLE_CHANGED')
        throw error
      }
    } catch (error) {
      console.error(error)
      return finish('PROFILE_PFP_GOOGLE_ERROR')
    }
    finish('PROFILE_PFP_GOOGLE_SUCCESS', 'success')
  })(req, res, next)
}
