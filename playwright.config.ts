import { defineConfig } from '@playwright/test';

import { PORT_VARIABLE, resolvePort } from './tests/e2e/port.mjs';

// Picked once here; the server and the test workers read it back from the
// environment, so every part of one run agrees and two runs never collide.
const { port, explicit } = resolvePort();

export default defineConfig({
  testDir: 'tests/e2e',
  // Every test launches its own Chromium with its own fresh profile, so
  // tests share no storage and can run side by side. Hosted CI runners have
  // few cores.
  workers: process.env.CI ? 2 : 4,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 30_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  webServer: {
    command: 'node tests/e2e/server.mjs',
    url: `http://127.0.0.1:${port}/health`,
    env: { [PORT_VARIABLE]: String(port) },
    // Only a server on a port someone chose on purpose may be reused. A
    // port picked automatically belongs to this run alone.
    reuseExistingServer: explicit && !process.env.CI,
  },
});
