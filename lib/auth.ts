import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "./db";
import type { User } from "@prisma/client";

const COOKIE = "cream_session";
const MAX_AGE = 60 * 60 * 10; // 10h: covers a full shift on a shared computer; idle logout handles the rest

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s && process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set in production");
  return new TextEncoder().encode(s ?? "dev-only-secret-change-me");
}

export const isManager = (u: Pick<User, "role">) => u.role === "MANAGER" || u.role === "ADMIN";
export const canEditEvents = (u: Pick<User, "role" | "canEditEvents">) => isManager(u) || u.canEditEvents;
export const isAdmin = (u: Pick<User, "role">) => u.role === "ADMIN";

export async function createSession(userId: string) {
  const token = await new SignJWT({ uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  cookies().set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export function destroySession() {
  cookies().delete(COOKIE);
}

/** Loads the user fresh from the DB on every call so deactivations and role changes apply at once. */
export async function getCurrentUser(): Promise<User | null> {
  const token = cookies().get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const user = await prisma.user.findUnique({ where: { id: String(payload.uid) } });
    return user && user.active ? user : null;
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<User> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireManager(): Promise<User> {
  const u = await requireUser();
  if (!isManager(u)) redirect("/");
  return u;
}

export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  if (!isAdmin(u)) redirect("/manager");
  return u;
}
