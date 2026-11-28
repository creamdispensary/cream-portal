// One-time Google sign-in that gives the site permission to save files into your Drive folder.
// With DRIVE_FOLDER_ID set (an existing folder) it asks for full Drive access; without it, only for a folder the site creates itself.
// GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run drive-auth
import http from "http";

const id = process.env.GOOGLE_CLIENT_ID;
const secret = process.env.GOOGLE_CLIENT_SECRET;
if (!id || !secret) { console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first (see DEPLOY.md, step 4)."); process.exit(1); }
const PORT = 53682;
const redirect = `http://localhost:${PORT}`;
const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: "code", scope: process.env.DRIVE_FOLDER_ID ? "https://www.googleapis.com/auth/drive" : "https://www.googleapis.com/auth/drive.file", access_type: "offline", prompt: "consent" });

http.createServer(async (req, res) => {
  const code = new URL(req.url ?? "/", redirect).searchParams.get("code");
  if (!code) { res.end("Waiting for Google..."); return; }
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }) });
  const j = (await r.json()) as { refresh_token?: string; error_description?: string };
  res.end(j.refresh_token ? "All set. You can close this tab and go back to Terminal." : `Google did not give a token: ${j.error_description ?? "unknown error"}`);
  if (j.refresh_token) console.log(`\nGOOGLE_REFRESH_TOKEN=${j.refresh_token}\n\nCopy that line into your hosting environment variables (and keep it private).`);
  else console.error("No refresh token returned. Open the link again and approve every screen.");
  process.exit(j.refresh_token ? 0 : 1);
}).listen(PORT, () => console.log(`\nOpen this link in your browser and approve access:\n\n${url}\n`));
