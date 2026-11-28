// Creates (or resets) the first admin login on a fresh database.
// ADMIN_EMAIL=you@cream.online ADMIN_PASSWORD='a-long-password' ADMIN_NAME=Heinrich npm run create-admin
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
async function main() {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const pw = process.env.ADMIN_PASSWORD ?? "";
  const name = process.env.ADMIN_NAME ?? "Admin";
  if (!email || pw.length < 10) throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 10 characters.");
  const passwordHash = await bcrypt.hash(pw, 10);
  await prisma.user.upsert({
    where: { email },
    update: { passwordHash, role: "ADMIN", active: true },
    create: { email, name, scheduleName: name, jobTitle: "Manager", role: "ADMIN", passwordHash, payType: "HOURLY", payRateCents: 0 },
  });
  console.log(`Admin login ready: ${email}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); }).finally(() => prisma.$disconnect());
