import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// Staff from the Nov 30 - Dec 6 schedule. Emails for everyone except Heinrich and John are
// PLACEHOLDERS and pay rates are 0: update them in Manager > Employees after first login.
const staff = [
  { name: "Heinrich", scheduleName: "Heinrich", email: "heinrich@cream.online", jobTitle: "Manager", role: "ADMIN" },
  { name: "John", scheduleName: "John", email: "john@cream.online", jobTitle: "Manager", role: "MANAGER" },
  { name: "Kareem", scheduleName: "Kareem", email: "kareem@cream.online", jobTitle: "Security", role: "EMPLOYEE" },
  { name: "Nia", scheduleName: "Nia", email: "nia@cream.online", jobTitle: "BudTend.", role: "EMPLOYEE" },
  { name: "John W.", scheduleName: "John W.", email: "john.w@cream.online", jobTitle: "Security", role: "EMPLOYEE" },
  { name: "Tiff", scheduleName: "Tiff", email: "tiff@cream.online", jobTitle: "BudTend.", role: "EMPLOYEE" },
  { name: "Aja", scheduleName: "Aja", email: "aja@cream.online", jobTitle: "BudTend.", role: "EMPLOYEE" },
  { name: "Loren", scheduleName: "Loren", email: "loren@cream.online", jobTitle: "Security", role: "EMPLOYEE" },
];

async function main() {
  const pw = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
  const hash = await bcrypt.hash(pw, 10);
  for (const s of staff) {
    await prisma.user.upsert({
      where: { email: s.email },
      update: {},
      create: { ...s, passwordHash: hash, payType: "HOURLY", payRateCents: 0 },
    });
  }
  console.log(`Seeded ${staff.length} users. Temporary password for all: ${pw}`);
}
main().finally(() => prisma.$disconnect());
