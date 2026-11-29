import passport from 'passport'
import express from 'express'
import rateLimit from '../../middlewares/rateLimit.js'
import { finishGooglePhotoImport } from './googlePhoto.js'
import { isGooglePhotoCallback } from './state.js'

export default function ({ db, config }) {
  const router = express.Router()

  router.use(rateLimit)

  router.get(
    '/',
    passport.authenticate('oidc-login', {
      scope: ['profile', 'email'],
    }),
  )

  // Callback route once OIDC has authenticated the user
  const finishSignIn = passport.authenticate('oidc-login', {
    successRedirect: '/',
    failureRedirect: '/login',
    failureMessage: 'Unable to sign-in using OIDC',
    failureFlash: true,
  })
  router.get('/redirect', (req, res, next) => {
    if (isGooglePhotoCallback(req))
      return finishGooglePhotoImport(db, config, req, res, next)
    return finishSignIn(req, res, next)
  })

  router.use(['/link', '/unlink'], (req, res, next) => {
    if (!req.isAuthenticated()) return res.redirect('/login')
    next()
  })

  router.get(
    '/link',
    passport.authenticate('oidc-link', {
      scope: ['profile'],
    }),
  )

  router.get(
    '/link/redirect',
    passport.authenticate('oidc-link', {
      session: false,
      failureRedirect: '/profile',
      failureFlash: true,
    }),
    (_req, res) => {
      res.redirect('/profile')
    },
  )

  router.get('/unlink', async (req, res) => {
    try {
      const doc = await db.get(req.session.passport.user)
      if (!doc.password) {
        req.flash('error', _CC.lang('PROFILE_OIDC_PASSWORD_NEEDED'))
        return res.redirect('/profile')
      }
      delete doc.oauthConnections.oidc
      delete doc.oauthConnections.oidcIssuer
      await db.put(doc)
      req.flash('success', _CC.lang('LOGIN_SSO_UNLINK_SUCCESS'))
    } catch (_err) {
      req.flash('error', _CC.lang('LOGIN_SSO_UNLINK_FAILURE'))
    }
    res.redirect('/profile')
  })

  return router
}
