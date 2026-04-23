/**
 * Jest config for the EcoTrip backend.
 *
 * Backend is pure ESM ("type": "module" in package.json), so Jest is run
 * with --experimental-vm-modules and we intentionally disable every
 * transformer — source files are native ES modules already.
 */
export default {
  testEnvironment: 'node',
  transform: {},
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  moduleFileExtensions: ['js', 'mjs'],
  verbose: true,
  testTimeout: 15000,
  clearMocks: true,
};
