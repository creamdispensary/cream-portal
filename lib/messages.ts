import { prisma } from "./db";
import { isForUser, recipientIds } from "./messagesCore";

export type BannerMessage = { id: string; body: string; author: string; createdAt: Date };

/** Live messages this person should still see on their dashboard (newest first). */
export async function bannerFor(userId: string): Promise<BannerMessage[]> {
  const rows = await prisma.message.findMany({
    where: { takenDownAt: null, acks: { none: { userId } }, OR: [{ postAt: null }, { postAt: { lte: new Date() } }] },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return rows
    .filter((m: { audience: string }) => isForUser(m.audience, userId))
    .map((m: { id: string; body: string; authorName: string; createdAt: Date }) => ({ id: m.id, body: m.body, author: m.authorName, createdAt: m.createdAt }));
}

export type MessageRow = {
  id: string; body: string; audience: string; authorName: string; createdAt: Date; takenDownAt: Date | null; takenDownBy: string | null; postAt: Date | null;
  recipients: number; gotIt: number;
};

/** Messages with "Got it" counts (only counting people who were meant to see it and are still active). */
export async function messageRows(take = 60): Promise<MessageRow[]> {
  const [msgs, users] = await Promise.all([
    prisma.message.findMany({ orderBy: { createdAt: "desc" }, take, include: { acks: true } }),
    prisma.user.findMany({ where: { active: true }, select: { id: true } }),
  ]);
  const active = users.map((u: { id: string }) => u.id);
  return msgs.map((m: any) => {
    const to = recipientIds(m.audience, active);
    return {
      id: m.id, body: m.body, audience: m.audience, authorName: m.authorName, createdAt: m.createdAt,
      takenDownAt: m.takenDownAt, takenDownBy: m.takenDownBy, postAt: m.postAt ?? null,
      recipients: to.length, gotIt: m.acks.filter((a: { userId: string }) => to.includes(a.userId)).length,
    };
  });
}
