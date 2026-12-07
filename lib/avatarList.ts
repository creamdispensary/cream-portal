/** The built-in avatar pictures (files in /public/avatars). Each can belong to one active person at a time. */
export const AVATARS: { slug: string; label: string }[] = [
  { slug: "retro-bud", label: "Retro Bud" },
  { slug: "friendly-beanie", label: "Friendly Beanie" },
  { slug: "pop-art-cloud", label: "Pop Art Cloud" },
  { slug: "clay-character", label: "Clay Character" },
  { slug: "groovy-flower", label: "Groovy Flower" },
  { slug: "flask-sticker", label: "Flask Sticker" },
  { slug: "neon-cat", label: "Neon Cat" },
  { slug: "cosmic-moon", label: "Cosmic Moon" },
  { slug: "mountain-emblem", label: "Mountain Emblem" },
  { slug: "embroidered-van", label: "Embroidered Van" },
  { slug: "space-astronaut", label: "Space Astronaut" },
  { slug: "cozy-sloth", label: "Cozy Sloth" },
  { slug: "happy-robot", label: "Happy Robot" },
  { slug: "tropical-pineapple", label: "Tropical Pineapple" },
  { slug: "coffee-ghost", label: "Coffee Ghost" },
  { slug: "zen-frog", label: "Zen Frog" },
  { slug: "night-owl", label: "Night Owl" },
  { slug: "cosmic-alien", label: "Cosmic Alien" },
  { slug: "desert-cactus", label: "Desert Cactus" },
  { slug: "seventies-retro", label: "Seventies Retro" },
  { slug: "streetwear-leaf", label: "Streetwear Leaf" },
  { slug: "vaporwave-cat", label: "Vaporwave Cat" },
  { slug: "enchanted-mushroom", label: "Enchanted Mushroom" },
  { slug: "pixel-leaf", label: "Pixel Leaf" },
  { slug: "happy-lighter", label: "Happy Lighter" },
  { slug: "bubblegum-sculpture", label: "Bubblegum Sculpture" },
  { slug: "shades-panther", label: "Shades Panther" },
  { slug: "sunflower-shades", label: "Sunflower Shades" },
  { slug: "lotus-frog", label: "Lotus Frog" },
  { slug: "stained-glass-leaf", label: "Stained Glass Leaf" },
  { slug: "planet-earth", label: "Planet Earth" },
  { slug: "inky-black-cat", label: "Inky Black Cat" },
  { slug: "cool-raccoon", label: "Cool Raccoon" },
  { slug: "flying-saucer", label: "Flying Saucer" },
  { slug: "checkerboard-smiley", label: "Checkerboard Smiley" },
  { slug: "hummingbird", label: "Hummingbird" },
  { slug: "streetwear-teddy", label: "Streetwear Teddy" },
  { slug: "french-bulldog", label: "French Bulldog" },
  { slug: "space-kitten", label: "Space Kitten" },
  { slug: "snowy-yeti", label: "Snowy Yeti" },
];
export const avatarSlugs = new Set(AVATARS.map((a) => a.slug));

type AvatarUser = { id: string; avatarPreset: string | null; avatarUpload: boolean; avatarVer: number };

/** The picture to show for someone, or null (then the star is shown). */
export function avatarSrc(u: AvatarUser): string | null {
  if (u.avatarPreset && avatarSlugs.has(u.avatarPreset)) return `/avatars/${u.avatarPreset}.jpg`;
  if (u.avatarUpload) return `/api/avatar/${u.id}?v=${u.avatarVer}`;
  return null;
}

/** Looks like a JPEG file? (the browser always converts uploads to JPEG before sending). */
export const isJpeg = (b: Uint8Array) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const MAX_AVATAR_BYTES = 250_000;
