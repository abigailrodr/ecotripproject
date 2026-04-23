// Shared UI helpers: Tailwind class merge, money formatting, green-score colours, image URLs.
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const CURRENCY_SYMBOLS = { GBP: '£', EUR: '€', USD: '$' };

export const CURRENCY_CONFIG = {
  GBP: { symbol: '£', name: 'British Pound' },
  EUR: { symbol: '€', name: 'Euro' },
  USD: { symbol: '$', name: 'US Dollar' },
};

export const formatCost = (amount, currency = 'GBP') => {
  const symbol = CURRENCY_SYMBOLS[currency] || '£';
  return `${symbol}${Number(amount || 0).toFixed(2)}`;
};

export const getGreenScoreColor = (score) => {
  if (score >= 70) return 'text-green-600 bg-green-100';
  if (score >= 40) return 'text-yellow-600 bg-yellow-100';
  return 'text-red-600 bg-red-100';
};

export const CHART_COLORS = ['#2E5C55', '#D97C56', '#5C7068', '#7BA17F', '#C9A86A'];

/**
 * Resolve an image URL that may be a backend-relative proxy path
 * ("/api/places/photo?ref=...") against VITE_BACKEND_URL. Absolute
 * URLs and data: URIs are returned unchanged.
 *
 * Used for Places photos where the backend deliberately omits any
 * absolute host so that the API key is never leaked to the browser.
 */
export function resolveImageUrl(url) {
  if (!url) return null;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  const base = import.meta.env.VITE_BACKEND_URL || '';
  return url.startsWith('/') ? `${base}${url}` : url;
}

/**
 * Strip any non-http(s) URL from untrusted input (Gemini output, etc.)
 * so that `<a href={unsafe}>` cannot become a `javascript:` / `data:`
 * exec vector. Returns null for anything that isn't a plain web URL.
 */
export function safeUrl(url) {
  if (!url || typeof url !== 'string') return null;
  try {
    const parsed = new URL(url, 'https://placeholder.local');
    return /^https?:$/i.test(parsed.protocol) ? url : null;
  } catch {
    return null;
  }
}
