const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Settings = require('../models/Settings');

const protect = async (req, res, next) => {
  const token = req.cookies?.jwt_token || (
    req.headers.authorization?.startsWith('Bearer')
      ? req.headers.authorization.split(' ')[1]
      : null
  );

  if (token) {
    try {

      // BUG-10 Fix: Fail immediately if JWT_SECRET is missing instead of falling back to a hardcoded string
      if (!process.env.JWT_SECRET) {
        throw new Error('FATAL: JWT_SECRET environment variable is missing.');
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      req.user = await User.findById(decoded.id).select('-password');

      if (!req.user) {
        res.status(401);
        return next(new Error('User account not found. Please log out and log in again.'));
      }

      return next();
    } catch (error) {
      console.error(error);
      res.status(401);
      return next(new Error('Not authorized, token failed'));
    }
  }

  res.status(401);
  return next(new Error('Not authorized, no token'));
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403);
      return next(
        new Error(`User role ${req.user?.role} is not authorized to access this route`)
      );
    }
    next();
  };
};

const requirePermission = (permission) => {
  return (req, res, next) => {
    if (!req.user) {
      res.status(401);
      return next(new Error('Not authorized'));
    }

    // Super Admin & Admin bypass
    if (req.user.role === 'admin' || req.user.isSuperAdmin) {
      return next();
    }

    // Check if user has the specific permission in their permissions object
    if (req.user.permissions && req.user.permissions[permission] === true) {
      return next();
    }

    res.status(403);
    return next(new Error(`Access denied. You do not have permission to access the ${permission} module.`));
  };
};

// Blocks premium-package features (AI forecasting, marketing analyzers) on the basic plan
const requirePremium = async (req, res, next) => {
  try {
    const settings = await Settings.findOne().select('subscriptionPlan').lean();
    if ((settings?.subscriptionPlan || 'premium') === 'premium') return next();
    res.status(402);
    return next(new Error('This feature is part of the Premium package. Upgrade your plan to unlock it.'));
  } catch (error) {
    return next(error);
  }
};

// Sets req.user when a valid token is present; guests continue without one
const optionalProtect = (req, res, next) => {
  const hasToken = req.cookies?.jwt_token || req.headers.authorization?.startsWith('Bearer');
  if (!hasToken) return next();
  return protect(req, res, next);
};

module.exports = { protect, optionalProtect, authorize, requirePermission, requirePremium };
