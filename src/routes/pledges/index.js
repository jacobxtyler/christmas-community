import express from 'express'

import rateLimit from '../../middlewares/rateLimit.js'
import verifyAuth from '../../middlewares/verifyAuth.js'

export default function (db) {
  const router = express.Router()
  router.use(rateLimit)

  const wishlistManager = _CC.wishlistManager

  const notGuest = (req, res, next) => {
    if (req.user._id === '_CCUNKNOWN') return res.redirect('/login')
    next()
  }

  router.get('/', verifyAuth(), notGuest, async (req, res) => {
    const me = req.user._id
    const { rows } = await db.allDocs({ include_docs: true })

    const groups = new Map()
    const group = (user) => {
      if (!groups.has(user)) groups.set(user, { user, items: [], removed: [] })
      return groups.get(user)
    }

    let total = 0
    let purchased = 0
    for (const { doc } of rows) {
      if (doc._id === me) {
        for (const tombstone of doc.removedPledges ?? []) {
          group(tombstone.owner).removed.push(tombstone)
        }
        continue
      }
      for (const item of doc.wishlist ?? []) {
        if (item.pledgedBy !== me) continue
        group(doc._id).items.push(item)
        total += 1
        if (item.purchased) purchased += 1
      }
    }

    res.render('pledges', {
      title: _CC.lang('PLEDGES_TITLE'),
      groups: [...groups.values()].sort((a, b) =>
        a.user < b.user ? -1 : a.user > b.user ? 1 : 0,
      ),
      summary: { total, purchased },
    })
  })

  router.post(
    '/removed/:user/:itemId/dismiss',
    verifyAuth(),
    notGuest,
    async (req, res) => {
      try {
        const wishlist = await wishlistManager.get(req.user._id)
        await wishlist.dismissRemovedPledge(req.params.user, req.params.itemId)
        req.flash('success', _CC.lang('PLEDGES_DISMISS_SUCCESS'))
      } catch (error) {
        req.flash('error', `${error}`)
      }
      res.redirect('/pledges')
    },
  )

  router.post(
    '/:user/:itemId/purchased',
    verifyAuth(),
    notGuest,
    async (req, res) => {
      try {
        const wishlist = await wishlistManager.get(req.params.user)
        const value = req.body?.purchased
        await wishlist.setPurchased(
          req.params.itemId,
          req.user._id,
          value === 'on' || value === 'true',
        )
        req.flash('success', _CC.lang('PLEDGES_PURCHASED_SUCCESS'))
      } catch (error) {
        req.flash('error', `${error}`)
      }
      res.redirect('/pledges')
    },
  )

  router.post(
    '/:user/:itemId/unpledge',
    verifyAuth(),
    notGuest,
    async (req, res) => {
      try {
        const wishlist = await wishlistManager.get(req.params.user)
        await wishlist.fetch()
        const item = await wishlist.get(req.params.itemId)
        if (item.pledgedBy !== req.user._id) {
          throw new Error(_CC.lang('WISHLIST_UNPLEDGE_GUARD'))
        }
        await wishlist.unpledge(item.id)
        req.flash('success', _CC.lang('WISHLIST_UNPLEDGE_SUCCESS'))
      } catch (error) {
        req.flash('error', `${error}`)
      }
      res.redirect('/pledges')
    },
  )

  return router
}
