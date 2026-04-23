/**
 * Google Places backend proxy. Keeps the API key server-side, inserts a
 * Postgres-backed cache (via cacheService) with per-call TTLs, and falls
 * back to safe defaults when the key is missing or a call fails.
 */

import { Client } from '@googlemaps/google-maps-services-js';
import env from '../config/env.js';
import logger from '../utils/logger.js';
import { cached, cacheGet, cacheSet } from './cacheService.js';

const client = new Client({});

const TTL_GEOCODE = 60 * 60 * 24 * 30; // 30 days
const TTL_PHOTO = 60 * 60 * 24 * 14;   // 14 days

export async function geocodeDestination(destination) {
  if (!destination) return null;
  const cacheKey = `geocode:${destination.trim().toLowerCase()}`;
  return cached(cacheKey, TTL_GEOCODE, async () => {
    try {
      if (!env.googlePlacesApiKey) {
        logger.warn('Google Places API key not configured, using fallback coordinates');
        return { formatted_address: destination, latitude: 48.8566, longitude: 2.3522, place_id: null };
      }

      const response = await client.geocode({
        params: { address: destination, key: env.googlePlacesApiKey },
      });

      if (response.data.results && response.data.results.length > 0) {
        const result = response.data.results[0];
        return {
          formatted_address: result.formatted_address,
          latitude: result.geometry.location.lat,
          longitude: result.geometry.location.lng,
          place_id: result.place_id,
        };
      }

      return { formatted_address: destination, latitude: 48.8566, longitude: 2.3522, place_id: null };
    } catch (err) {
      logger.error('Geocoding error', { error: err.message });
      return { formatted_address: destination, latitude: 48.8566, longitude: 2.3522, place_id: null };
    }
  });
}

/** Tokenless photo URL pointing at our own /api/places/photo proxy. */
function buildProxyPhotoUrl(photoRef, maxwidth = 600) {
  if (!photoRef) return null;
  return `/api/places/photo?ref=${encodeURIComponent(photoRef)}&w=${maxwidth}`;
}

export async function getPlacePhoto(placeName, destination) {
  if (!placeName || !destination) return null;
  const cacheKey = `photo:${placeName}|${destination}`.toLowerCase();
  return cached(cacheKey, TTL_PHOTO, async () => {
    try {
      if (!env.googlePlacesApiKey) return null;
      const response = await client.textSearch({
        params: { query: `${placeName} ${destination}`, key: env.googlePlacesApiKey },
      });
      const results = response.data.results;
      if (results && results.length > 0 && results[0].photos?.length > 0) {
        return buildProxyPhotoUrl(results[0].photos[0].photo_reference, 400);
      }
      return null;
    } catch (err) {
      logger.error('Place photo error', { error: err.message, placeName });
      return null;
    }
  });
}

/**
 * Fetch a Google Place Photo server-side (key attached here only). Returns
 * { buffer, contentType } or null. Caching and rate-limiting live in the route.
 */
export async function fetchPlacePhotoBytes(photoRef, maxwidth = 600) {
  if (!photoRef || !env.googlePlacesApiKey) return null;
  const url = new URL('https://maps.googleapis.com/maps/api/place/photo');
  url.searchParams.set('photo_reference', photoRef);
  url.searchParams.set('maxwidth', String(Math.min(Math.max(parseInt(maxwidth, 10) || 600, 64), 1600)));
  url.searchParams.set('key', env.googlePlacesApiKey);
  try {
    const res = await fetch(url.toString(), { redirect: 'follow' });
    if (!res.ok) {
      logger.warn('Upstream place-photo returned non-200', { status: res.status });
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { buffer: buf, contentType: res.headers.get('content-type') || 'image/jpeg' };
  } catch (err) {
    logger.error('Place photo fetch error', { error: err.message });
    return null;
  }
}

const TTL_AUTOCOMPLETE = 60 * 60 * 24;
const TTL_DETAILS = 60 * 60 * 24 * 14;

/** Places Autocomplete proxy. Only caches non-empty results so a transient
 *  failure can't poison the cache for 24h. */
export async function autocompletePlaces(input, types = '(cities)') {
  if (!input || input.length < 2) return [];
  const cacheKey = `ac:${types}:${input.trim().toLowerCase()}`;
  const hit = await cacheGet(cacheKey);
  if (hit != null) return hit;

  try {
    if (!env.googlePlacesApiKey) return [];
    const response = await client.placeAutocomplete({
      params: { input, types, key: env.googlePlacesApiKey },
    });
    const predictions = (response.data.predictions || []).map((p) => ({
      place_id: p.place_id,
      description: p.description,
      main_text: p.structured_formatting?.main_text || p.description,
      secondary_text: p.structured_formatting?.secondary_text || '',
    }));
    if (predictions.length > 0) {
      await cacheSet(cacheKey, predictions, TTL_AUTOCOMPLETE);
    }
    return predictions;
  } catch (err) {
    const body = err.response?.data;
    logger.error('Places autocomplete error', {
      error: err.message,
      http_status: err.response?.status,
      body_type: typeof body,
      body_preview:
        typeof body === 'string'
          ? body.slice(0, 500)
          : JSON.stringify(body)?.slice(0, 500),
      request_url: err.config?.url,
    });
    return [];
  }
}

/** Look up a place by name + context; used to enrich activities and hotels. */
export async function getPlaceDetailsByName(name, contextText) {
  if (!name) return null;
  const cacheKey = `details:${(name + '|' + (contextText || '')).toLowerCase()}`;
  return cached(cacheKey, TTL_DETAILS, async () => {
    try {
      if (!env.googlePlacesApiKey) return null;
      const textSearch = await client.textSearch({
        params: { query: `${name} ${contextText || ''}`.trim(), key: env.googlePlacesApiKey },
      });
      const top = textSearch.data.results?.[0];
      if (!top?.place_id) return null;
      const details = await client.placeDetails({
        params: {
          place_id: top.place_id,
          fields: ['name', 'website', 'url', 'rating', 'photo', 'geometry', 'formatted_address'],
          key: env.googlePlacesApiKey,
        },
      });
      const d = details.data.result || {};
      const photoRef = d.photos?.[0]?.photo_reference;
      return {
        place_id: top.place_id,
        name: d.name || top.name,
        website: d.website || null,
        maps_url: d.url || `https://www.google.com/maps/place/?q=place_id:${top.place_id}`,
        rating: d.rating ?? top.rating ?? null,
        formatted_address: d.formatted_address || top.formatted_address,
        photo_url: buildProxyPhotoUrl(photoRef, 600),
        latitude: d.geometry?.location?.lat ?? top.geometry?.location?.lat ?? null,
        longitude: d.geometry?.location?.lng ?? top.geometry?.location?.lng ?? null,
      };
    } catch (err) {
      logger.error('Place details error', { error: err.message, name });
      return null;
    }
  });
}

