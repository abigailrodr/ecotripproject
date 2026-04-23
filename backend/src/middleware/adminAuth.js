/**
 * Role-based admin gate.
 *
 * MUST be chained AFTER the `auth` middleware (see routes/admin.js which
 * calls `router.use(auth, adminAuth)`). By the time this runs, req.user is
 * guaranteed to be a live DB row, and req.user.role is the authoritative
 * source — not a claim in the JWT, which a user cannot change themselves.
 *
 * Returns 403 (not 401) on failure because the user IS authenticated; they
 * just aren't allowed to access this resource. The distinction matters for
 * error-handling on the client.
 */
const adminAuth = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

export default adminAuth;
