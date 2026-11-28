import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'

test('rate limiter answers 429 once the limit is exceeded', async (t) => {
  process.env.RATE_LIMIT_MAX = '3'
  const { default: rateLimit } = await import('../src/middlewares/rateLimit.js')
  const app = express()
  const router = express.Router()
  router.use(rateLimit)
  router.get('/', (_req, res) => res.send('ok'))
  app.use(router)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}/`

  for (let i = 0; i < 3; i++) assert.equal((await fetch(url)).status, 200)
  const blocked = await fetch(url)
  assert.equal(blocked.status, 429)
  assert.ok(blocked.headers.get('retry-after'))
})
