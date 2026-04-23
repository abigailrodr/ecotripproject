// Joi schemas for express route bodies (auth, trips, admin, etc.).
import Joi from 'joi';

const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

export const registerSchema = Joi.object({
  name: Joi.string().min(2).max(100).required(),
  email: Joi.string().email().required(),
  password: Joi.string().pattern(passwordPattern).required().messages({
    'string.pattern.base': 'Password must be at least 8 characters with 1 uppercase, 1 lowercase, and 1 number',
  }),
});

export const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required(),
});

export const profileUpdateSchema = Joi.object({
  name: Joi.string().min(2).max(100),
  email: Joi.string().email(),
}).min(1);

export const passwordUpdateSchema = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().pattern(passwordPattern).required().messages({
    'string.pattern.base': 'Password must be at least 8 characters with 1 uppercase, 1 lowercase, and 1 number',
  }),
});

export const tripGenerateSchema = Joi.object({
  origin: Joi.string().min(2).max(200).required(),
  destination: Joi.string().min(2).max(200).required(),
  start_date: Joi.date().iso().required(),
  end_date: Joi.date().iso().greater(Joi.ref('start_date')).required(),
  budget: Joi.number().min(100).max(100000).required(),
  currency: Joi.string().valid('GBP', 'EUR', 'USD').default('GBP'),
  group_size: Joi.number().integer().min(1).max(50).default(1),
  interests: Joi.array().items(Joi.string()).min(1).required(),
  travel_style: Joi.string().valid('budget', 'balanced', 'luxury', 'eco_optimised').default('balanced'),
  accommodation_preference: Joi.string().valid('hostel', 'hotel_budget', 'hotel_standard', 'hotel_luxury', 'eco_lodge', 'airbnb', 'camping').default('hotel_standard'),
  transport_preference: Joi.string().valid('train', 'bus', 'car', 'mixed').default('mixed'),
  carbon_budget_kg: Joi.number().min(0).max(10000).optional().allow(null),
});

/**
 * PUT /api/trips/:id — partial updates to a trip row.
 *
 * Every key is optional but must be shaped correctly if present. We allow
 * the same superset of columns that Trip.update whitelists at the model
 * layer, and explicitly reject unknown keys so stray fields from a buggy
 * client can't sneak into an UPDATE. JSONB columns are validated
 * structurally (objects/arrays) rather than as strings so pg doesn't end
 * up storing a double-encoded string.
 */
export const tripUpdateSchema = Joi.object({
  destination: Joi.string().min(2).max(200),
  origin: Joi.string().min(2).max(200),
  start_date: Joi.date().iso(),
  end_date: Joi.date().iso(),
  budget: Joi.number().min(0).max(1000000),
  currency: Joi.string().valid('GBP', 'EUR', 'USD'),
  group_size: Joi.number().integer().min(1).max(50),
  interests: Joi.array().items(Joi.string()),
  travel_style: Joi.string().valid('budget', 'balanced', 'luxury', 'eco_optimised'),
  accommodation_preference: Joi.string().valid(
    'hostel', 'hotel_budget', 'hotel_standard', 'hotel_luxury', 'eco_lodge', 'airbnb', 'camping'
  ),
  transport_preference: Joi.string().valid('train', 'bus', 'car', 'mixed'),
  itinerary: Joi.object(),
  total_carbon_kg: Joi.number().min(0),
  total_cost: Joi.number().min(0),
  green_score: Joi.number().integer().min(0).max(100),
  carbon_budget_kg: Joi.number().min(0).max(10000).allow(null),
  is_public: Joi.boolean(),
  selected_transport: Joi.object().allow(null),
  selected_hotel: Joi.object().allow(null),
}).min(1);

export const expenseSchema = Joi.object({
  trip_id: Joi.number().integer().positive().required(),
  category: Joi.string().valid('transport', 'accommodation', 'food', 'activities', 'shopping', 'other').required(),
  description: Joi.string().max(500).allow(''),
  amount: Joi.number().positive().required(),
  currency: Joi.string().valid('GBP', 'EUR', 'USD').default('GBP'),
  expense_date: Joi.date().iso().required(),
});

export const validate = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) {
    const messages = error.details.map((d) => d.message);
    return res.status(400).json({ error: 'Validation failed', details: messages });
  }
  req.body = value;
  next();
};
