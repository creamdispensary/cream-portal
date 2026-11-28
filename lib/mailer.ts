import { prisma } from "./db";

type Mail = { to: string; cc?: string[]; subject: string; html: string; text?: string };

let tokenCache: { token: string; exp: number } | null = null;

export const graphConfigured = () =>
  Boolean(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET);

export async function graphToken(): Promise<string> {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const res = await fetch(`https://login.microsoftonline.com/${process.env.MS_TENANT_ID}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.MS_CLIENT_ID!,
      client_secret: process.env.MS_CLIENT_SECRET!,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
  });
  if (!res.ok) throw new Error(`Microsoft token request failed (${res.status})`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

/**
 * Sends through Microsoft Graph as MAIL_FROM (an Outlook/Microsoft 365 mailbox). If Graph isn't
 * configured yet, the email is recorded as LOGGED so nothing is lost and the flow can be tested.
 * Returns the final status so callers can retry on FAILED.
 */
export async function sendMail(m: Mail): Promise<"SENT" | "LOGGED" | "FAILED"> {
  const cc = (m.cc ?? []).filter(Boolean);
  const log = (status: string, error = "") =>
    prisma.emailLog.create({
      data: { to: m.to, cc: cc.join(", "), subject: m.subject, body: m.text ?? m.html, status, error },
    });

  if (!graphConfigured()) {
    await log("LOGGED");
    return "LOGGED";
  }
  try {
    const from = process.env.MAIL_FROM ?? "info@cream.online";
    const token = await graphToken();
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          subject: m.subject,
          body: { contentType: "HTML", content: m.html },
          toRecipients: [{ emailAddress: { address: m.to } }],
          ccRecipients: cc.map((a) => ({ emailAddress: { address: a } })),
        },
        saveToSentItems: true,
      }),
    });
    if (!res.ok) throw new Error(`Graph sendMail ${res.status}: ${(await res.text()).slice(0, 300)}`);
    await log("SENT");
    return "SENT";
  } catch (e) {
    await log("FAILED", e instanceof Error ? e.message : String(e));
    return "FAILED";
  }
}

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
