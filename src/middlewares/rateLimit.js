import { rateLimit } from 'express-rate-limit'

const DEFAULT_MAX = 300
const parsed = Number.parseInt(process.env.RATE_LIMIT_MAX ?? '', 10)

// One shared limiter: requests to every router that uses it count together,
// per client IP (see TRUST_PROXY). Set RATE_LIMIT_MAX to change the limit per
// 15 minutes.
export default rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
})
