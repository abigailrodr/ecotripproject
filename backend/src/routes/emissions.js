import { Router } from 'express';
import EmissionFactor from '../models/EmissionFactor.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { getBenchmarks, loadFactorsFromDb } from '../services/carbonService.js';
import { DEFAULT_FACTORS } from '../services/carbonEngine.js';

const router = Router();

/**
 * Public endpoint: full emission factor table + benchmarks (sources: latest gov.uk conversion factors).
 * Powers the /methodology page and the frontend live-recalculator.
 *
 * `resolved_factors` is the merged {transport, accommodation, activity} map
 * that the backend actually uses for calculations — DEFAULT_FACTORS overlaid
 * with any admin overrides stored in the `emission_factors` table. The
 * frontend imports this as its source of truth so the live-editing banner
 * never drifts from what gets persisted on save.
 */
router.get(
  '/factors',
  asyncHandler(async (_req, res) => {
    let rows = [];
    try {
      rows = await EmissionFactor.getAll();
    } catch {
      rows = [];
    }
    const resolved = await loadFactorsFromDb();
    res.json({
      db_factors: rows,
      default_factors: DEFAULT_FACTORS,
      resolved_factors: resolved,
      benchmarks: getBenchmarks(),
      sources: [
        {
          label: 'UK Department for Environment, Food & Rural Affairs (DEFRA) — Greenhouse gas reporting: conversion factors 2025',
          url: 'https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2025',
        },
        {
          label: 'UK Department for Energy Security & Net Zero (DESNZ) — GHG conversion factors methodology paper 2025',
          url: 'https://assets.publishing.service.gov.uk/media/6846b0870392ed9b784c0187/2025-GHG-CF-methodology-paper.pdf',
        },
        {
          label: 'Hot or Cool Institute — 1.5-Degree Lifestyles: Towards a fair consumption space for all (2022)',
          url: 'https://hotorcool.org/1-5-degree-lifestyles-report/',
        },
        {
          label: 'Intergovernmental Panel on Climate Change (IPCC) — AR6 Working Group III, Chapter 10 (Transport)',
          url: 'https://www.ipcc.ch/report/ar6/wg3/chapter/chapter-10/',
        },
      ],
      methodology_notes: [
        'Main journey emissions = one-way haversine distance × 2 × mode factor × group size',
        'Local transport emissions sum haversine distances between consecutive same-day activities × mode factor × group size',
        'Accommodation emissions = nights × type factor × ceil(group_size / room_capacity)',
        'Activity emissions = base factor × sqrt(duration_hours / 2) × group size',
        'Green score = piecewise-linear anchored at 0 → 100, Paris 6.6 kg → 80, UK avg 20 kg → 50, 40 kg → 0',
      ],
    });
  })
);

export default router;
