export interface ServerConfig {
  geminiApiKey?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  supabaseServiceRoleKey?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  /** For the report form: the Resend key, and the developer's address that reports go to. */
  resendApiKey?: string;
  feedbackEmail?: string;
  /** Shared code that unlocks the API when Supabase login is not set up (e.g. a public demo). */
  appAccessCode?: string;
  /** Uses per day: of each user with Supabase, otherwise of everyone together. */
  aiDailyLimit: number;
  /** Uses per day of each Google account, when users sign in with Google. */
  aiUserDailyLimit: number;
  /** When Supabase isn't configured outside production, requests run as a single local user. */
  allowLocalMode: boolean;
}

// Keys pasted into a hosting dashboard often pick up a trailing newline or surrounding quotes,
// and Gemini then rejects them as "API key not valid". Strip both.
const cleanKey = (v?: string) => v?.trim().replace(/^(['"])(.*)\1$/, '$2').trim() || undefined;

export const configFromEnv = (env: Record<string, string | undefined>): ServerConfig => ({
  geminiApiKey: cleanKey(env.GEMINI_API_KEY),
  supabaseUrl: env.SUPABASE_URL || env.VITE_SUPABASE_URL || undefined,
  supabaseAnonKey: env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || undefined,
  supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY || undefined,
  googleClientId: cleanKey(env.GOOGLE_CLIENT_ID) ?? cleanKey(env.VITE_GOOGLE_CLIENT_ID),
  googleClientSecret: cleanKey(env.GOOGLE_CLIENT_SECRET),
  resendApiKey: cleanKey(env.RESEND_API_KEY),
  feedbackEmail: cleanKey(env.FEEDBACK_EMAIL),
  appAccessCode: cleanKey(env.APP_ACCESS_CODE),
  aiDailyLimit: Number(env.AI_DAILY_LIMIT) > 0 ? Number(env.AI_DAILY_LIMIT) : 300,
  aiUserDailyLimit: Number(env.AI_USER_DAILY_LIMIT) > 0 ? Number(env.AI_USER_DAILY_LIMIT) : 30,
  allowLocalMode: !env.VERCEL && env.NODE_ENV !== 'production',
});
