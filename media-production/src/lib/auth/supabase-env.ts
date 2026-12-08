// AI-authored (Claude Code), feature 010.

/** The address and the public key used for sign-in only. Never the service role key. */
export function supabaseAuthEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  }
  return { url, key };
}

/** The session Supabase keeps in the browser; long ones are split into numbered parts. */
export const isSessionCookie = (name: string) => /^sb-.+-auth-token(\.\d+)?$/.test(name);
