export function matchUser<T extends { name: string; scheduleName: string | null }>(users: T[], name: string): T | undefined {
  const n = name.trim().toLowerCase();
  return users.find((u) => u.scheduleName?.trim().toLowerCase() === n) ?? users.find((u) => u.name.trim().toLowerCase() === n);
}
