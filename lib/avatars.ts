import { prisma } from "./db";
import { avatarSlugs } from "./avatarList";

/** Built-in pictures that an active person already has. They are not offered to anyone else. */
export async function takenAvatars(exceptUserId?: string): Promise<Set<string>> {
  const claims = await prisma.avatarClaim.findMany({ where: exceptUserId ? { NOT: { userId: exceptUserId } } : {} });
  if (claims.length === 0) return new Set();
  const active = await prisma.user.findMany({ where: { active: true, id: { in: claims.map((c) => c.userId) } }, select: { id: true } });
  const ok = new Set(active.map((u) => u.id));
  return new Set(claims.filter((c) => ok.has(c.userId)).map((c) => c.slug));
}

/** Removes someone's avatar (built-in or uploaded), so the star shows again and the picture is free for others. */
export async function clearAvatar(userId: string): Promise<void> {
  await prisma.avatarClaim.deleteMany({ where: { userId } });
  await prisma.user.update({ where: { id: userId }, data: { avatarPreset: null, avatarUpload: false } });
  await prisma.userAvatar.deleteMany({ where: { userId } });
}

/** Gives a built-in picture to someone if nobody active has it. Returns an error message, or null when it worked. */
export async function pickPreset(userId: string, slug: string): Promise<string | null> {
  if (!avatarSlugs.has(slug)) return "That picture isn't available.";
  // a picture still claimed by someone who is no longer active (or no longer exists) is free again
  const held = await prisma.avatarClaim.findUnique({ where: { slug } });
  if (held && held.userId !== userId) {
    const owner = await prisma.user.findUnique({ where: { id: held.userId }, select: { active: true } });
    if (owner?.active) return "Someone else already has that picture. Please choose another.";
    await prisma.avatarClaim.deleteMany({ where: { slug } });
    await prisma.user.updateMany({ where: { id: held.userId, avatarPreset: slug }, data: { avatarPreset: null } });
  }
  try {
    // swap my old claim for the new one in one step; the slug is the primary key, so two people can never both get it
    await prisma.$transaction([
      prisma.avatarClaim.deleteMany({ where: { userId } }),
      prisma.avatarClaim.create({ data: { slug, userId } }),
      prisma.user.update({ where: { id: userId }, data: { avatarPreset: slug, avatarUpload: false } }),
    ]);
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return "Someone else just picked that picture. Please choose another.";
    throw e;
  }
  await prisma.userAvatar.deleteMany({ where: { userId } });
  return null;
}
