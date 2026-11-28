import bcrypt from 'bcrypt-nodejs'
import express from 'express'

export default function (db) {
  const router = express.Router()

  router.get('/:code', async (req, res) => {
    const row = (await db.allDocs({ include_docs: true })).rows.find(
      ({ doc }) => doc.signupToken === req.params.code,
    )

    res.render('confirm-account', { doc: row ? row.doc : undefined })
  })

  router.post('/:code', async (req, res, next) => {
    const row = (await db.allDocs({ include_docs: true })).rows.find(
      ({ doc }) => doc.signupToken === req.params.code,
    )

    const doc = row?.doc
    if (!doc || !(doc.expiry > Date.now()))
      return res.redirect(`/confirm-account/${req.params.code}`)

    bcrypt.hash(req.body.password, null, null, async (err, passwordHash) => {
      if (err) return next(err)

      doc.password = passwordHash
      delete doc.signupToken
      delete doc.expiry

      try {
        await db.put(doc)
      } catch (err) {
        if (err.status === 409)
          return res.redirect(`/confirm-account/${req.params.code}`)
        return next(err)
      }

      req.login({ _id: doc._id }, (err) => {
        if (err) {
          console.log(err)
          req.flash('error', err.message)
          return res.redirect('/')
        }
        req.flash('success', _CC.lang('CONFIRM_ACCOUNT_SUCCESS'))
        res.redirect('/')
      })
    })
  })

  return router
}
