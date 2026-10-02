const jwt = require('jsonwebtoken');
const User = require('../models/User'); // adjust path to your existing User model

/**
 * protect
 * Reads the JWT from the httpOnly cookie set at login, verifies it,
 * loads the user, and rejects deactivated accounts. Attaches the
 * user to req.user so later middleware/controllers know who is
 * making the request.
 */
async function protect(req, res, next) {
  // DEV-ONLY bypass: set DISABLE_AUTH=true in your .env to skip login
  // checks while testing in Postman. Never set this in production or
  // leave it set before your Sprint evaluation — restrictTo below
  // also short-circuits when this is on, so BOTH checks are skipped.
  if (process.env.DISABLE_AUTH === 'true') {
    req.user = {
      _id: process.env.DEV_FAKE_ADMIN_ID || '000000000000000000000000',
      role: 'Administrator',
      active: true,  // user model has active not isActive
    };
    return next();
  }

  try {
    // Prefer the Authorization header (Bearer <token>) if present —
    // this is what Postman will send when testing manually.
    // Fall back to the httpOnly cookie, which is what the real
    // React frontend uses.
    let token = req.cookies?.token;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      return res.status(401).json({ message: 'User no longer exists' });
    }
    if (!user.active) {
      return res.status(403).json({ message: 'Account is deactivated' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired session' });
  }
}

/**
 * restrictTo
 * Role gate. Usage: restrictTo('Administrator')
 * Must run after `protect`, since it relies on req.user.role.
 */
function restrictTo(...allowedRoles) {
  return (req, res, next) => {
    if (process.env.DISABLE_AUTH === 'true') {
      return next(); // bypass is already fully "admin" from protect()
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: 'You do not have permission to perform this action',
      });
    }
    next();
  };
}

module.exports = { protect, restrictTo };
