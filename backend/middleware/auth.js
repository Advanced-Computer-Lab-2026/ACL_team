import jwt from "jsonwebtoken";
import User from "../models/User.js";
/**
 * protect
 * Reads the JWT from the httpOnly cookie set at login, verifies it,
 * loads the user, and rejects deactivated accounts. Attaches the
 * user to req.user so later middleware/controllers know who is
 * making the request.
 */
async function protect(req, res, next) {
  try {
    const token = req.cookies?.token;
    if (!token) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      return res.status(401).json({ message: 'User no longer exists' });
    }
    if (!user.isActive) {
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
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: 'You do not have permission to perform this action',
      });
    }
    next();
  };
}

export { protect, restrictTo };
