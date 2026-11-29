import rateLimit from '../../middlewares/rateLimit.js'
import verifyAuth from '../../middlewares/verifyAuth.js'
import express from 'express'

export default function () {
  const router = express.Router()

  router.use(rateLimit)

  router.get('/', verifyAuth(), (_req, res) => res.render('logout'))
  router.post('/', (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err)
      res.redirect('/')
    })
  })

  return router
}
