// /api/auth — register, login, session (me), profile, password. Login/register are rate-limited.
import { Router } from 'express';
import User from '../models/User.js';
import { hashPassword, comparePassword } from '../utils/password.js';
import { generateToken } from '../utils/jwt.js';
import { asyncHandler, ValidationError, AuthError } from '../middleware/errorHandler.js';
import { validate, registerSchema, loginSchema, profileUpdateSchema, passwordUpdateSchema } from '../utils/validators.js';
import auth from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.post(
  '/register',
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { name, email, password } = req.body;

    const existing = await User.findByEmail(email);
    if (existing) {
      throw new ValidationError('An account with this email already exists');
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({ name, email, passwordHash });
    const token = generateToken({ id: user.id, email: user.email, role: user.role });

    res.status(201).json({
      access_token: token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  })
);

router.post(
  '/login',
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const user = await User.findByEmail(email);
    if (!user || !user.is_active) {
      throw new AuthError('Invalid email or password');
    }

    const valid = await comparePassword(password, user.password_hash);
    if (!valid) {
      throw new AuthError('Invalid email or password');
    }

    const token = generateToken({ id: user.id, email: user.email, role: user.role });

    res.json({
      access_token: token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  })
);

router.get(
  '/me',
  auth,
  asyncHandler(async (req, res) => {
    // Never cache the current-user endpoint. The browser's default
    // ETag/304 caching was serving a stale response after a profile
    // edit, which caused the Navbar / Dashboard to keep displaying
    // the pre-edit name until a hard refresh.
    res.set('Cache-Control', 'no-store');
    res.json({ user: req.user });
  })
);

router.put(
  '/profile',
  auth,
  validate(profileUpdateSchema),
  asyncHandler(async (req, res) => {
    const { name, email } = req.body;

    if (email && email !== req.user.email) {
      const existing = await User.findByEmail(email);
      if (existing) {
        throw new ValidationError('Email is already in use');
      }
    }

    const updated = await User.update(req.user.id, { name, email });
    res.json({ user: updated });
  })
);

router.put(
  '/password',
  auth,
  validate(passwordUpdateSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;

    const user = await User.findByEmail(req.user.email);
    if (!user) {
      throw new AuthError('User not found');
    }
    const valid = await comparePassword(currentPassword, user.password_hash);
    if (!valid) {
      throw new AuthError('Current password is incorrect');
    }

    const passwordHash = await hashPassword(newPassword);
    await User.updatePassword(req.user.id, passwordHash);

    res.json({ message: 'Password updated successfully' });
  })
);

export default router;
