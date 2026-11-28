import { randomUUID } from 'node:crypto'
import path from 'node:path'
import fileUpload from 'express-fileupload'
import { nanoid } from 'nanoid'
import { defaultPicture } from '../../utils/ensurePfp.js'
import {
  discardPictureFile,
  saveProfilePicture,
} from '../../utils/profilePicture.js'

export function requireAccount(req, res, next) {
  if (!req.isAuthenticated())
    return res.redirect(_CC.config.defaultFailureRedirect)
  next()
}

export function pictureFormToken(req) {
  if (req.session.pictureForm?.userId !== req.user._id) {
    req.session.pictureForm = { userId: req.user._id, token: nanoid() }
  }
  return req.session.pictureForm.token
}

export function requirePictureToken(req, res, next) {
  const form = req.session.pictureForm
  if (
    !form ||
    form.userId !== req.user._id ||
    form.token !== req.body?.pictureToken
  ) {
    return res.sendStatus(403)
  }
  next()
}

export function requirePictures(config, admin = false) {
  return (req, res, next) => {
    if (!config.pfp || (admin && !req.user.admin)) return res.sendStatus(403)
    next()
  }
}

const imageTypes = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg', 'image/jpg'],
  '.jpeg': ['image/jpeg', 'image/jpg'],
}

export function registerPictureRoutes(router, { db, config, admin = false }) {
  const prefix = admin ? '/edit' : ''
  const target = admin ? '/:userToEdit' : ''
  const username = (req) => (admin ? req.params.userToEdit : req.user._id)
  const redirect = (req) =>
    admin
      ? `/admin-settings/edit/${encodeURIComponent(username(req))}`
      : '/profile'
  const maxBytes = Math.floor(config.pfpUploadMaxSize * 1024 * 1024)
  const checkAccess = [requireAccount, requirePictures(config, admin)]

  router.post(
    `${prefix}/upload-pfp${target}`,
    ...checkAccess,
    fileUpload({ limits: { fileSize: maxBytes + 1, files: 2 } }),
    requirePictureToken,
    async (req, res) => {
      const photo = req.files?.profilePicture
      const extension =
        photo && !Array.isArray(photo) && path.extname(photo.name).toLowerCase()
      let errorKey
      if (!photo) errorKey = 'PROFILE_PFP_UPLOAD_NO_FILE'
      else if (!imageTypes[extension]?.includes(photo.mimetype))
        errorKey = 'PROFILE_PFP_UPLOAD_FILE_TYPE'
      else if (photo.truncated || photo.size > maxBytes)
        errorKey = 'PROFILE_PFP_UPLOAD_FILE_SIZE'

      if (errorKey) {
        req.flash('error', _CC.lang(errorKey))
        return res.redirect(redirect(req))
      }

      const file = randomUUID() + extension
      try {
        const user = await db.get(username(req))
        await photo.mv(path.join(_CC.uploadDir, file))
        await saveProfilePicture(db, user, { file })
      } catch (error) {
        await discardPictureFile(file)
        console.error(error)
        req.flash('error', _CC.lang('PROFILE_PFP_UPLOAD_ERROR'))
        return res.redirect(redirect(req))
      }
      req.flash('success', _CC.lang('PROFILE_PFP_UPLOAD_SUCCESS'))
      res.redirect(redirect(req))
    },
  )

  router.post(
    `${prefix}/remove-pfp${target}`,
    ...checkAccess,
    requirePictureToken,
    async (req, res) => {
      try {
        const user = await db.get(username(req))
        if (user.pfp?.file || user.pfp?.url) {
          const picture = await defaultPicture(db)
          await saveProfilePicture(db, user, { ...picture, removed: true })
          req.flash('success', _CC.lang('PROFILE_PFP_REMOVE_SUCCESS'))
        }
      } catch (error) {
        console.error(error)
        req.flash('error', _CC.lang('PROFILE_PFP_REMOVE_ERROR'))
      }
      res.redirect(redirect(req))
    },
  )
}
