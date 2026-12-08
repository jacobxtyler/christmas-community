import {
  addInvitedUser,
  normalizeEmail,
  updateSignInEmail,
} from '../oidc/accounts.js'
import rateLimit from '../../middlewares/rateLimit.js'
import verifyAuth from '../../middlewares/verifyAuth.js'
import express from 'express'
import { nanoid } from 'nanoid'
import { pictureFormToken, registerPictureRoutes } from '../profile/picture.js'

const SECRET_TOKEN_LENGTH = 32
const SECRET_TOKEN_LIFETIME =
  // One week, approximately. Doesn't need to be perfect.
  1000 * // milliseconds
  60 * // seconds
  60 * // minutes
  24 * // hours
  7 // days

export default function ({ db, config, ensurePfp }) {
  const router = express.Router()
  router.use(rateLimit)

  router.get('/', verifyAuth(), (req, res) => {
    if (!req.user.admin) return res.redirect('/')
    db.allDocs({ include_docs: true })
      .then((docs) => {
        res.render('adminSettings', {
          title: _CC.lang('ADMIN_SETTINGS_HEADER'),
          users: docs.rows,
        })
      })
      .catch((err) => {
        throw err
      })
  })

  router.post('/add', verifyAuth(), async (req, res, next) => {
    if (!req.user.admin) return res.redirect('/')
    const { newUserUsername, newUserEmail = '' } = req.body
    const username =
      typeof newUserUsername === 'string' && newUserUsername.trim()
    const email = normalizeEmail(newUserEmail)

    async function showError(key) {
      const { rows } = await db.allDocs({ include_docs: true })
      res.render('adminSettings', {
        add_user_error: _CC.lang(key),
        title: _CC.lang('ADMIN_SETTINGS_HEADER'),
        users: rows,
        newUserUsername: username,
        newUserEmail: typeof newUserEmail === 'string' ? newUserEmail : '',
      })
    }

    try {
      if (!username)
        return await showError('ADMIN_SETTINGS_USERS_ADD_ERROR_USERNAME_EMPTY')
      if (typeof newUserEmail !== 'string' || (newUserEmail.trim() && !email)) {
        return await showError('ADMIN_SETTINGS_USERS_ADD_ERROR_EMAIL_INVALID')
      }
      const added = await addInvitedUser(
        db,
        {
          _id: username,
          admin: false,
          wishlist: [],
          signupToken: nanoid(SECRET_TOKEN_LENGTH),
          expiry: Date.now() + SECRET_TOKEN_LIFETIME,
        },
        email,
      )
      if (!added)
        return await showError('ADMIN_SETTINGS_USERS_ADD_ERROR_EMAIL_EXISTS')
      await ensurePfp(username)
      res.redirect(`/admin-settings/edit/${encodeURIComponent(username)}`)
    } catch (err) {
      if (err.status === 409)
        return showError(
          'ADMIN_SETTINGS_USERS_ADD_ERROR_USERNAME_EXISTS',
        ).catch(next)
      return next(err)
    }
  })

  router.get('/edit/:userToEdit', verifyAuth(), async (req, res, next) => {
    if (!req.user.admin) return res.redirect('/')
    try {
      const doc = await db.get(req.params.userToEdit)
      if (config.pfp && !doc.pfp) doc.pfp = await ensurePfp(doc._id)
      delete doc.password
      if (!doc.oauthConnections?.oidc) req.session.signInEmailToken ??= nanoid()
      res.render('admin-user-edit', {
        user: doc,
        signInEmailToken: req.session.signInEmailToken,
        pictureToken: config.pfp ? pictureFormToken(req) : null,
      })
    } catch (error) {
      next(error)
    }
  })

  registerPictureRoutes(router, { db, config, admin: true })

  router.post(
    '/edit/sign-in-email/:userToEdit',
    verifyAuth(),
    async (req, res, next) => {
      if (!req.user.admin) return res.redirect('/')
      const { signInEmail, signInEmailToken } = req.body
      if (
        !req.session.signInEmailToken ||
        signInEmailToken !== req.session.signInEmailToken
      )
        return res.sendStatus(403)

      const username = req.params.userToEdit
      const redirect = `/admin-settings/edit/${encodeURIComponent(username)}`
      const email = normalizeEmail(signInEmail)
      if (typeof signInEmail !== 'string' || (signInEmail.trim() && !email)) {
        req.flash(
          'error',
          _CC.lang('ADMIN_SETTINGS_USERS_ADD_ERROR_EMAIL_INVALID'),
        )
        return res.redirect(redirect)
      }

      try {
        const result = await updateSignInEmail(db, username, email)
        if (result === 'linked') {
          req.flash('error', _CC.lang('ADMIN_USER_EDIT_SIGN_IN_EMAIL_LINKED'))
        } else if (result === 'duplicate') {
          req.flash(
            'error',
            _CC.lang('ADMIN_SETTINGS_USERS_ADD_ERROR_EMAIL_EXISTS'),
          )
        } else {
          req.flash('success', _CC.lang('ADMIN_USER_EDIT_SIGN_IN_EMAIL_SAVED'))
        }
        return res.redirect(redirect)
      } catch (error) {
        if (error.status === 409) {
          req.flash('error', _CC.lang('ADMIN_USER_EDIT_SIGN_IN_EMAIL_CONFLICT'))
          return res.redirect(redirect)
        }
        return next(error)
      }
    },
  )

  router.post(
    '/edit/refresh-signup-token/:userToEdit',
    verifyAuth(),
    async (req, res) => {
      if (!req.user.admin) return res.redirect('/')
      const doc = await db.get(req.params.userToEdit)
      doc.signupToken = nanoid(SECRET_TOKEN_LENGTH)
      doc.expiry = new Date().getTime() + SECRET_TOKEN_LIFETIME
      await db.put(doc)
      return res.redirect(`/admin-settings/edit/${req.params.userToEdit}`)
    },
  )

  router.post('/edit/resetpw/:userToEdit', verifyAuth(), async (req, res) => {
    if (!req.user.admin) return res.redirect('/')
    const doc = await db.get(req.params.userToEdit)
    doc.pwToken = nanoid(SECRET_TOKEN_LENGTH)
    doc.pwExpiry = new Date().getTime() + SECRET_TOKEN_LIFETIME
    await db.put(doc)
    return res.redirect(`/admin-settings/edit/${req.params.userToEdit}`)
  })

  router.post(
    '/edit/cancelresetpw/:userToEdit',
    verifyAuth(),
    async (req, res) => {
      if (!req.user.admin) return res.redirect('/')
      const doc = await db.get(req.params.userToEdit)
      delete doc.pwToken
      delete doc.pwExpiry
      await db.put(doc)
      return res.redirect(`/admin-settings/edit/${req.params.userToEdit}`)
    },
  )

  router.post('/edit/rename/:userToRename', verifyAuth(), async (req, res) => {
    if (!req.user.admin && req.user._id !== req.params.userToRename)
      return res.redirect('/')
    if (!req.body.newUsername) {
      req.flash(
        'error',
        _CC.lang('ADMIN_SETTINGS_USERS_EDIT_NO_USERNAME_PROVIDED'),
      )
      return res.redirect(`/admin-settings/edit/${req.params.userToRename}`)
    }
    if (req.body.newUsername === req.params.userToRename) {
      req.flash('error', _CC.lang('ADMIN_SETTINGS_USERS_EDIT_SAME_NAME'))
      return res.redirect(`/admin-settings/edit/${req.params.userToRename}`)
    }

    const oldName = req.params.userToRename
    const newName = req.body.newUsername

    const userDoc = await db.get(oldName)
    userDoc._id = newName
    delete userDoc._rev
    try {
      await db.put(userDoc)
      try {
        const usersBulk = []
        const users = (await db.allDocs({ include_docs: true })).rows
        for (const { doc: user } of users) {
          for (const item of user.wishlist) {
            if (item.pledgedBy === oldName) item.pledgedBy = newName
            if (item.addedBy === oldName) item.addedBy = newName
          }
          for (const tombstone of user.removedPledges ?? []) {
            if (tombstone.owner === oldName) tombstone.owner = newName
          }
          usersBulk.push(user)
        }

        await db.bulkDocs(usersBulk)
        await db.remove(await db.get(oldName))

        await _CC.wishlistManager.clearCache()

        req.flash('success', _CC.lang('ADMIN_SETTINGS_USERS_EDIT_RENAMED_USER'))
        return res.redirect(`/wishlist/${newName}`)
      } catch (error) {
        console.log(error, error.stack)
        await db.remove(await db.get(newName))
        throw error
      }
    } catch (error) {
      req.flash('error', error.message)
      return res.redirect(`/admin-settings/edit/${oldName}`)
    }
  })

  router.post(
    '/edit/impersonate/:userToEdit',
    verifyAuth(),
    async (req, res) => {
      if (!req.user.admin) return res.redirect('/')
      req.login({ _id: req.params.userToEdit }, (err) => {
        if (err) {
          req.flash('error', err.message)
          return res.redirect(`/admin-settings/edit/${req.params.userToEdit}`)
        }
        req.flash(
          'success',
          _CC.lang(
            'ADMIN_SETTINGS_USERS_EDIT_IMPERSONATE_SUCCESS',
            req.params.userToEdit,
          ),
        )
        res.redirect('/')
      })
    },
  )

  router.post(
    '/edit/promote/:userToPromote',
    verifyAuth(),
    async (req, res) => {
      if (!req.user.admin) return res.redirect('/')
      const user = await db.get(req.params.userToPromote)
      if (!user) {
        req.flash(
          'error',
          _CC.lang('ADMIN_SETTINGS_USERS_EDIT_PROMOTE_DEMOTE_NOT_FOUND'),
        )
        return res.redirect(`/admin-settings/edit/${req.params.userToPromote}`)
      }
      if (user.admin) {
        req.flash(
          'error',
          _CC.lang('ADMIN_SETTINGS_USERS_EDIT_PROMOTE_ALREADY_ADMIN'),
        )
        return res.redirect(`/admin-settings/edit/${req.params.userToPromote}`)
      }

      user.admin = true
      await db.put(user)

      req.flash(
        'success',
        _CC.lang('ADMIN_SETTINGS_USERS_EDIT_PROMOTE_SUCCESS', user._id),
      )
      return res.redirect(`/admin-settings/edit/${req.params.userToPromote}`)
    },
  )

  router.post('/edit/demote/:userToDemote', verifyAuth(), async (req, res) => {
    if (!req.user.admin) return res.redirect('/')
    if (req.user._id === req.params.userToDemote) {
      req.flash('error', _CC.lang('ADMIN_SETTINGS_USERS_EDIT_DEMOTE_SELF'))
      return res.redirect(`/admin-settings/edit/${req.params.userToDemote}`)
    }

    const user = await db.get(req.params.userToDemote)

    if (!user) {
      req.flash(
        'error',
        _CC.lang('ADMIN_SETTINGS_USERS_EDIT_PROMOTE_DEMOTE_NOT_FOUND'),
      )
      return res.redirect(`/admin-settings/edit/${req.params.userToDemote}`)
    }
    if (!user.admin) {
      req.flash('error', _CC.lang('ADMIN_SETTINGS_USERS_EDIT_DEMOTE_NOT_ADMIN'))
      return res.redirect(`/admin-settings/edit/${req.params.userToDemote}`)
    }

    user.admin = false
    await db.put(user)

    req.flash(
      'success',
      _CC.lang('ADMIN_SETTINGS_USERS_EDIT_DEMOTE_SUCCESS', user._id),
    )
    return res.redirect(`/admin-settings/edit/${req.params.userToDemote}`)
  })

  router.post('/edit/remove/:userToRemove', verifyAuth(), async (req, res) => {
    try {
      if (!req.user.admin) return res.redirect('/')

      const userToRemove = await db.get(req.params.userToRemove)
      if (userToRemove.admin) {
        req.flash(
          'error',
          _CC.lang('ADMIN_SETTINGS_USERS_EDIT_DELETE_FAIL_ADMIN'),
        )
        return res.redirect('/admin-settings')
      }
      await db.remove(userToRemove)

      const { rows } = await db.allDocs()
      for (const row of rows) {
        const wishlist = await _CC.wishlistManager.get(row.id)
        for (const item of wishlist.items) {
          if (item.addedBy === userToRemove._id) {
            await wishlist.remove(item.id)
          } else if (item.pledgedBy === userToRemove._id) {
            await wishlist.unpledge(item.id)
          }
        }
      }

      req.flash(
        'success',
        _CC.lang(
          'ADMIN_SETTINGS_USERS_EDIT_DELETE_SUCCESS',
          req.params.userToRemove,
        ),
      )
    } catch (error) {
      req.flash('error', `${error}`)
    }

    res.redirect('/admin-settings')
  })

  router.get('/clear-wishlists', verifyAuth(), async (req, res) => {
    if (!req.user.admin) return res.redirect('/')
    res.render('admin-clear-wishlists')
  })

  router.post('/clear-wishlists', verifyAuth(), async (req, res) => {
    if (!req.user.admin) return res.redirect('/')

    const usersBulk = []
    const { rows: users } = await db.allDocs({ include_docs: true })
    for (const { doc: user } of users) {
      user.wishlist = []
      delete user.removedPledges
      usersBulk.push(user)
    }
    await db.bulkDocs(usersBulk)

    await _CC.wishlistManager.clearCache()

    req.flash('success', _CC.lang('ADMIN_SETTINGS_CLEARDB_SUCCESS'))
    res.redirect('/admin-settings')
  })

  return router
}
