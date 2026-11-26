'use client';
import { createBrowserClient } from '@supabase/ssr';

/**
 * Browser client using the anon key — RLS enforces row-level access.
 * Safe to use in Client Components.
 */
export function createSupabaseBrowserClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
