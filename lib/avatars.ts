import { prisma } from "./db";
import { avatarSlugs } from "./avatarList";

/** Built-in pictures that an active person already has. They are not offered to anyone else. */
export async function takenAvatars(exceptUserId?: string): Promise<Set<string>> {
  const rows = await prisma.user.findMany({ where: { active: true, avatarPreset: { not: null }, ...(exceptUserId ? { NOT: { id: exceptUserId } } : {}) }, select: { avatarPreset: true } });
  return new Set(rows.map((r) => r.avatarPreset!));
}

/** Removes someone's avatar (built-in or uploaded), so the star shows again and the picture is free for others. */
export async function clearAvatar(userId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { avatarPreset: null, avatarUpload: false } });
  await prisma.userAvatar.deleteMany({ where: { userId } });
}

/** Gives a built-in picture to someone if nobody active has it. Returns an error message, or null when it worked. */
export async function pickPreset(userId: string, slug: string): Promise<string | null> {
  if (!avatarSlugs.has(slug)) return "That picture isn't available.";
  // a picture held by someone who is no longer active is free again
  await prisma.user.updateMany({ where: { avatarPreset: slug, active: false }, data: { avatarPreset: null } });
  try {
    await prisma.user.update({ where: { id: userId }, data: { avatarPreset: slug, avatarUpload: false } });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return "Someone else just picked that picture. Please choose another.";
    throw e;
  }
  await prisma.userAvatar.deleteMany({ where: { userId } });
  return null;
}
