// apps/web/src/lib/returnTo.ts
// Guards `location.state.returnTo` before it is used as a navigation target:
// only same-origin app paths pass, so a crafted state can't bounce a user to
// an external site ("//host" and "/\host" are treated as protocol-relative
// by browsers).
export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}
