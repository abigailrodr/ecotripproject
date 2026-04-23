// Axios client for the EcoTrip API: base URL, JWT on each request, 401 → logout event.
import axios from 'axios';

const API_URL = import.meta.env.VITE_BACKEND_URL || '';

const api = axios.create({ baseURL: `${API_URL}/api` });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('ecotrip_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/**
 * Custom event used to broadcast "the server rejected our token" to the
 * React tree. AuthProvider listens for this and clears its in-memory
 * `user` / `token` state so the UI can redirect to the auth page.
 * Without this, clearing only localStorage leaves AuthContext holding a
 * stale user and the Navbar continues to show "Welcome, X" while every
 * subsequent request fails.
 */
export const AUTH_LOGOUT_EVENT = 'ecotrip:auth-logout';

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('ecotrip_token');
      // Don't notify on the login call itself — that's expected to 401 on
      // bad creds and should surface as a normal error in the form.
      const url = err.config?.url || '';
      if (!url.includes('/auth/login') && !url.includes('/auth/register')) {
        window.dispatchEvent(new CustomEvent(AUTH_LOGOUT_EVENT));
      }
    }
    return Promise.reject(err);
  }
);

export default api;
export { api };
