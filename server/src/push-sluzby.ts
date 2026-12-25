/**
 * Push services browsers hand out endpoints for. The server POSTs to a stored
 * endpoint, so any other host would let an account aim those requests anywhere.
 */
const HOSTY = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
] as const;

/** Services that give each device its own subdomain. */
const PRIPONY = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"] as const;

export function jePushSluzba(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") {
    return false;
  }
  return (
    HOSTY.some((host) => url.hostname === host) ||
    PRIPONY.some((pripona) => url.hostname.endsWith(pripona))
  );
}
