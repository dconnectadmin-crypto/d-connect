// Redirect target after login. Prevents open redirects: only same-site paths inside the user's own area are allowed.
export function safeNext(next: string | null | undefined, home: string): string {
  if (!next || typeof next !== "string") return home;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f]/.test(next)) return home;
  return next === home || next.startsWith(home + "/") || next.startsWith(home + "?") ? next : home;
}
