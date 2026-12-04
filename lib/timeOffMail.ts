import { prisma } from "./db";
import { sendMail } from "./mailer";
import { recipientsFor } from "./mailRecipients";

export { emailNote, recipientsFor } from "./mailRecipients";

export async function managerEmails(): Promise<string[]> {
  const rows = await prisma.user.findMany({ where: { active: true, role: { in: ["MANAGER", "ADMIN"] } }, select: { email: true } });
  return rows.map((r: { email: string }) => r.email);
}

/** Sends one email: To the requester, Cc all managers. Returns SENT, LOGGED (email not connected yet) or FAILED. */
export async function mailRequesterAndManagers(requesterEmail: string, subject: string, html: string) {
  const { to, cc } = recipientsFor(requesterEmail, await managerEmails(), process.env.ALERT_TO ?? "info@cream.online");
  return sendMail({ to, cc, subject, html, text: html.replace(/<[^>]+>/g, " ") });
}
