const rateLimit = require("express-rate-limit");

// BUG-14 FIX: General API rate limiter
// 1000 requests per 15 minutes per IP (dashboards fire many parallel calls; 100 tripped 429s in normal use)
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // 1000 requests per windowMs
  message: "Too many requests from this IP, please try again later.",
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable `X-RateLimit-*` headers
  skip: (req) => {
    // Skip rate limiting for health check
    return req.path === "/health";
  },
});

// BUG-14 FIX: Strict rate limiter for authentication endpoints
// 5 requests per 15 minutes per IP
// Prevents brute-force attacks on login, OTP, and password reset endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 failed attempts per windowMs
  skipSuccessfulRequests: true, // correct logins never lock anyone out
  message: "Too many authentication attempts, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});

// Order placement: 5 per minute per IP
const orderLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  message: { message: 'Too many order attempts, please wait a minute.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Promo attempts: 10 per 10 minutes per IP (only counts requests that carry a code)
const promoLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  skip: (req) => !req.body?.promoCode,
  message: { message: 'Too many promo code attempts, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = { generalLimiter, authLimiter, orderLimiter, promoLimiter };
