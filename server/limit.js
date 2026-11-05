/**
 * A tiny fixed-window rate limiter — no dependency, per-process memory.
 * Enough to blunt password guessing and runaway assistant calls on a
 * single-instance deployment; swap for a Redis-backed limiter if you scale out.
 */

const buckets = new Map();

/**
 * @param {object} opts
 * @param {number} opts.max      requests allowed per window
 * @param {number} opts.windowMs window length in milliseconds
 * @param {string} opts.message  error message returned on 429
 */
function limiter({ max = 30, windowMs = 60_000, message = 'Too many requests — please slow down.' } = {}) {
  return function rateLimit(req, res, next) {
    const now = Date.now();
    const key = `${req.ip || req.connection?.remoteAddress || 'unknown'}:${req.path}`;

    // opportunistic cleanup so the map cannot grow without bound
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    }

    const bucket = buckets.get(key);
    if (!bucket || bucket.reset < now) {
      buckets.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > max) {
      res.setHeader('Retry-After', Math.ceil((bucket.reset - now) / 1000));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

module.exports = { limiter };
