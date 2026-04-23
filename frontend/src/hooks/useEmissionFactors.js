import { useEffect, useState } from 'react';
import api from '../services/api';
import { DEFAULT_FACTORS } from '../lib/carbonEngine';

// Merged factors from GET /emissions/factors; one in-flight fetch + module cache for the whole app.
let cached = null;
let inflight = null;

async function loadFactors() {
  if (cached) return cached;
  if (!inflight) {
    inflight = api
      .get('/emissions/factors')
      .then(({ data }) => {
        cached = data?.resolved_factors || DEFAULT_FACTORS;
        return cached;
      })
      .catch(() => {
        cached = DEFAULT_FACTORS;
        return cached;
      });
  }
  return inflight;
}

export function useEmissionFactors() {
  const [factors, setFactors] = useState(cached || DEFAULT_FACTORS);
  useEffect(() => {
    let mounted = true;
    loadFactors().then((f) => {
      if (mounted) setFactors(f);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return factors;
}
