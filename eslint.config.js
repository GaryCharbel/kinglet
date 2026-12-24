import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '.output/',
      '.wxt/',
      'node_modules/',
      'coverage/',
      'test-results/',
      'playwright-report/',
      'docs/',
      'tools/',
      'public/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['entrypoints/**/*.ts', 'src/**/*.ts'],
    languageOptions: { globals: globals.browser },
    rules: {
      // master rule: the storage module is the only code that stores data.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'wxt/utils/storage',
              message: 'Go through src/storage: it is the only storage code.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'browser',
          property: 'storage',
          message: 'Go through src/storage: it is the only storage code.',
        },
        {
          object: 'chrome',
          property: 'storage',
          message: 'Go through src/storage: it is the only storage code.',
        },
      ],
      // The page's own storage is never read or written.
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'Never touch page storage.' },
        { name: 'sessionStorage', message: 'Never touch page storage.' },
        { name: 'indexedDB', message: 'Never touch page storage.' },
        { name: 'fetch', message: 'The extension makes no network requests.' },
        {
          name: 'XMLHttpRequest',
          message: 'The extension makes no network requests.',
        },
        {
          name: 'WebSocket',
          message: 'The extension makes no network requests.',
        },
        {
          name: 'EventSource',
          message: 'The extension makes no network requests.',
        },
      ],
    },
  },
  {
    files: ['src/storage/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-properties': 'off',
    },
  },
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['tests/e2e/rival-extension/**/*.js', 'tests/fixtures/**/*.js'],
    languageOptions: { globals: globals.browser, sourceType: 'script' },
  },
  {
    // Playwright reads a fixture's dependencies from its first parameter,
    // which must be written as an object pattern even when it is empty.
    files: ['tests/e2e/fixtures.ts'],
    rules: { 'no-empty-pattern': 'off' },
  },
  prettier,
);
