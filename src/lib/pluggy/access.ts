import "server-only";

export function bankAccess(userId: string) {
  const owner = process.env.PLUGGY_OWNER_USER_ID?.trim();
  if (owner && owner !== userId) return "forbidden";
  return owner && process.env.PLUGGY_CLIENT_ID?.trim() &&
    process.env.PLUGGY_CLIENT_SECRET?.trim() && process.env.PLUGGY_ITEM_ID?.trim()
    ? "ready" : "setup";
}
