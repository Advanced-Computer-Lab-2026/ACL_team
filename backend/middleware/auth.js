/*
| protect / restrictTo for the academic term and course catalogue routes.
|
| The login token is read once for every request by middleware/authenticate.js
| (mounted in server.js), which sets req.user and already rejects expired
| tokens and deactivated accounts. These two functions only check the result.
| New routes can use middleware/requireRole.js, which does both in one step.
*/

/**
 * protect
 * Rejects requests without a logged-in user.
 */
function protect(req, res, next) {
  // DEV-ONLY bypass: set DISABLE_AUTH=true in your .env to skip login
  // checks while testing in Postman. Never set this in production or
  // leave it set before your Sprint evaluation — restrictTo below
  // also short-circuits when this is on, so BOTH checks are skipped.
  if (process.env.DISABLE_AUTH === 'true') {
    req.user = {
      _id: process.env.DEV_FAKE_ADMIN_ID || '000000000000000000000000',
      role: 'administrator',
      active: true,
    };
    return next();
  }

  if (!req.user) {
    return res.status(401).json({ message: 'Not authenticated' });
  }

  next();
}

/**
 * restrictTo
 * Role gate. Usage: restrictTo('administrator')
 * Roles are lowercase: student, advisor, coordinator, administrator.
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

export { protect, restrictTo };
