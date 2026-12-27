import { defineConfig } from '@playwright/test';

// Four dev servers: nothing configured (browser storage), a fake Supabase URL, and Google sign-in
// without and with a client secret, which lets sign-ins renew themselves.
// AI and Supabase are always mocked in the tests, so no keys are needed or spent.
export const LOCAL_URL = 'http://localhost:4310';
export const CLOUD_URL = 'http://localhost:4311';
export const DRIVE_URL = 'http://localhost:4312';
export const RENEW_URL = 'http://localhost:4313';

const server = (url: string, env: Record<string, string>) => ({
  command: `npx vite --port ${new URL(url).port} --strictPort`,
  url,
  env: { GEMINI_API_KEY: '', VITE_GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', RESEND_API_KEY: 'fake', FEEDBACK_EMAIL: 'developer@example.com', ...env },
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: LOCAL_URL,
    locale: 'zh-TW',
    viewport: { width: 1440, height: 900 },
    trace: process.env.CI ? 'on-first-retry' : 'off',
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: [
    server(LOCAL_URL, { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }),
    server(DRIVE_URL, { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com' }),
    server(RENEW_URL, { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'fake' }),
    server(CLOUD_URL, { VITE_SUPABASE_URL: 'https://fake.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' }),
  ],
});
