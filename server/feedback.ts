import { ServerConfig } from './config.js';
import { Handler, HttpError, readJson, route, sendJson } from './http.js';

// The "Report a problem" form. The message goes to the developer by email (Resend) and is not kept here.
// Resend's own test address can only write to the owner of the Resend account, which is all this needs.

const FROM = 'PulseCRM AI <onboarding@resend.dev>';
const MAX_MESSAGE = 3000;
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
/** Per sender and for the whole site, in this server's memory: enough to stop a flood of messages. */
const PER_SENDER = 5;
const PER_DAY = 50;

const oneLine = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export const createFeedback = (config: ServerConfig, fetchImpl: typeof fetch = fetch): Handler => {
  let day = '';
  let total = 0;
  const senders = new Map<string, number>();

  return route({
    POST: async (req, res) => {
      let host = '';
      try { host = new URL(req.headers.origin ?? '').host; } catch { /* refused below */ }
      if (!host || host !== req.headers.host) throw new HttpError(403, 'forbidden');
      if (!config.resendApiKey || !config.feedbackEmail) throw new HttpError(503, 'feedback_not_configured');

      const body = (await readJson<Record<string, unknown> | null>(req, 20_000)) ?? {};
      // A field people never see: only programs fill it in. They get the usual answer.
      if (body.website) return sendJson(res, 200, { ok: true });
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      if (!message || message.length > MAX_MESSAGE || (email && (email.length > 200 || !EMAIL_RE.test(email)))) throw new HttpError(400, 'bad_request');

      const today = new Date().toISOString().slice(0, 10);
      if (today !== day) { day = today; total = 0; senders.clear(); }
      const sender = String(req.headers['x-real-ip'] ?? req.socket?.remoteAddress ?? '');
      const sent = senders.get(sender) ?? 0;
      if (total >= PER_DAY || sent >= PER_SENDER) throw new HttpError(429, 'feedback_limit');
      total++;
      senders.set(sender, sent + 1);

      const answer = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: FROM,
          to: [config.feedbackEmail],
          ...(email ? { reply_to: email } : {}),
          subject: `[PulseCRM AI] ${oneLine(message, 60)}`,
          text: `${message}\n\n---\nReply to: ${email || '(not given)'}\nBrowser: ${oneLine(req.headers['user-agent'], 300)}`,
        }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (!answer?.ok) {
        total--;
        senders.set(sender, sent);
        console.error('[feedback] not sent:', answer?.status ?? 'network');
        throw new HttpError(502, 'feedback_failed');
      }
      sendJson(res, 200, { ok: true });
    },
  });
};
