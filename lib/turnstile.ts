// Cloudflare Turnstile (free bot check) for forms that reach our server.
// It switches on only when BOTH keys are set in Netlify's environment variables:
//   NEXT_PUBLIC_TURNSTILE_SITE_KEY  (public, shown in the page)
//   TURNSTILE_SECRET_KEY            (private, used here to verify)
// With either key missing, forms work exactly as before.

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

/** Server only. Returns true when the check passes or Turnstile is not configured. */
export async function verifyTurnstile(token: string | undefined, remoteIp?: string | null): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !TURNSTILE_SITE_KEY) return true;
  if (!token) return false;

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}
