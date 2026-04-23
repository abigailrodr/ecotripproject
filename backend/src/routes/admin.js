import { Router } from 'express';
import User from '../models/User.js';
import EmissionFactor from '../models/EmissionFactor.js';
import AdminAuditLog from '../models/AdminAuditLog.js';
import auth from '../middleware/auth.js';
import adminAuth from '../middleware/adminAuth.js';
import { asyncHandler, NotFoundError, ValidationError } from '../middleware/errorHandler.js';

const router = Router();

router.use(auth, adminAuth);

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const users = await User.getAll();
    res.json({ users });
  })
);

router.put(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) throw new ValidationError('Invalid user ID');

    const { is_active } = req.body;
    if (typeof is_active !== 'boolean') throw new ValidationError('is_active must be a boolean');

    const user = await User.setActive(id, is_active);
    if (!user) throw new NotFoundError('User not found');

    await AdminAuditLog.create({
      adminUserId: req.user.id,
      adminEmail: req.user.email,
      action: is_active ? 'activate_user' : 'deactivate_user',
      targetResource: 'users',
      targetId: id,
      details: { is_active },
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.json({ user });
  })
);

router.get(
  '/emission-factors',
  asyncHandler(async (req, res) => {
    const factors = await EmissionFactor.getAll();
    res.json({ emission_factors: factors });
  })
);

router.put(
  '/emission-factors/:id',
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) throw new ValidationError('Invalid emission factor ID');

    const { factor_kg_per_unit, description } = req.body;

    const updated = await EmissionFactor.update(id, {
      factorKgPerUnit: factor_kg_per_unit,
      description,
    });
    if (!updated) throw new NotFoundError('Emission factor not found');

    await AdminAuditLog.create({
      adminUserId: req.user.id,
      adminEmail: req.user.email,
      action: 'update_emission_factor',
      targetResource: 'emission_factors',
      targetId: id,
      details: { factor_kg_per_unit, description },
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.json({ emission_factor: updated });
  })
);

export default router;
