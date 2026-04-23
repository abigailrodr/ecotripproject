import { Router } from 'express';
import auth from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import {
  autocompletePlaces,
  getPlaceDetailsByName,
  fetchPlacePhotoBytes,
} from '../services/googlePlacesService.js';

const router = Router();

// GET /api/places/autocomplete?input=par&types=(cities)
router.get(
  '/autocomplete',
  auth,
  asyncHandler(async (req, res) => {
    const input = (req.query.input || '').toString();
    const types = (req.query.types || '(cities)').toString();
    const predictions = await autocompletePlaces(input, types);
    res.json({ predictions });
  })
);

// GET /api/places/details?name=Eiffel%20Tower&context=Paris
router.get(
  '/details',
  auth,
  asyncHandler(async (req, res) => {
    const name = (req.query.name || '').toString();
    const context = (req.query.context || '').toString();
    const details = await getPlaceDetailsByName(name, context);
    res.json({ details });
  })
);

/**
 * GET /api/places/photo?ref=<photo_reference>&w=600
 * Unauthenticated by design so <img src> tags work; the `ref` is an
 * opaque Google-issued token and the route is under the global rate limit.
 */
router.get(
  '/photo',
  asyncHandler(async (req, res) => {
    const ref = (req.query.ref || '').toString();
    const w = (req.query.w || '600').toString();
    if (!ref) return res.status(400).json({ error: 'Missing ref' });

    const photo = await fetchPlacePhotoBytes(ref, w);
    if (!photo) return res.status(502).json({ error: 'Photo unavailable' });

    res.setHeader('Content-Type', photo.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    // Helmet defaults to same-origin CORP; images are safe to share cross-origin.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(photo.buffer);
  })
);

export default router;
