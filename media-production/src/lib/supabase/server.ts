import { createClient } from '@supabase/supabase-js';

/**
 * Admin client using the service role key — bypasses RLS.
 * Use ONLY in Server Actions, Route Handlers, and Server Components.
 * NEVER import this in client-side code (Constitution Principle VI).
 */
export function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. ' +
        'Get the service role key from Supabase dashboard > Settings > API.'
    );
  }

  return createClient(url, key, {
    auth: { persistSession: false },
  });
}
