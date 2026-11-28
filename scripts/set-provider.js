// Build-time helper: switches the Prisma database type (local dev = sqlite, hosting = postgresql).
// Usage: node scripts/set-provider.js postgresql
const fs = require("fs");
const want = process.argv[2];
if (!["postgresql", "sqlite"].includes(want)) { console.error("Usage: node scripts/set-provider.js postgresql|sqlite"); process.exit(1); }
const p = "prisma/schema.prisma";
const s = fs.readFileSync(p, "utf8");
const out = s.replace(/(datasource db \{\s*provider\s*=\s*")[a-z]+(")/, `$1${want}$2`);
if (out === s && !s.includes(`provider = "${want}"`)) { console.error("Could not find the datasource block."); process.exit(1); }
fs.writeFileSync(p, out);
console.log(`Prisma database type is now ${want}.`);
