/**
 * JWT authentication middleware.
 *
 * Runs before every protected route. Three-step verification:
 *   1. Require an `Authorization: Bearer <token>` header. Missing or
 *      malformed → 401 immediately.
 *   2. Verify the JWT signature and expiry (jwt.js wraps jsonwebtoken).
 *      Tampered / expired tokens → 401.
 *   3. Look up the user by id from the decoded payload and confirm they
 *      still exist and are active. This is what makes the admin UI's
 *      "Deactivate user" button take effect immediately — once is_active
 *      is false, the user's next request is rejected, even though their
 *      JWT hasn't expired. We deliberately pay the DB round-trip for this
 *      real-time revocation semantic rather than relying solely on the
 *      token's signed claims.
 *
 * On success: req.user is populated with the fresh DB row (including the
 * up-to-date role field used by adminAuth).
 */
import { verifyToken } from '../utils/jwt.js';
import User from '../models/User.js';
import { AuthError } from './errorHandler.js';

const auth = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AuthError('No token provided');
    }

    const token = header.split(' ')[1];
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.id);

    // Real-time revocation: deactivated users are blocked even with a
    // still-valid JWT. See admin UI "Deactivate" action.
    if (!user || !user.is_active) {
      throw new AuthError('User not found or deactivated');
    }

    req.user = user;
    next();
  } catch (err) {
    if (err instanceof AuthError) {
      return res.status(401).json({ error: err.message });
    }
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};

export default auth;
