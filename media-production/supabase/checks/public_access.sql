-- Read only. Run in the Supabase SQL Editor before Google sign-in goes live (feature 010).
--
-- With Supabase sign-in, anyone with a Google account gets the database role "authenticated"
-- and holds the public key. This lists whatever they could reach without going through the
-- site. Expected result: NO ROWS. If a row appears, send it before pushing.

SELECT 'a policy opens rows or files' AS problem, schemaname || '.' || tablename || ': ' || policyname AS what
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
UNION ALL
SELECT 'a table without row level security', relname::text
FROM pg_class
WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND NOT relrowsecurity
UNION ALL
SELECT 'a view that reads past row level security', relname::text
FROM pg_class
WHERE relnamespace = 'public'::regnamespace AND relkind IN ('v', 'm')
UNION ALL
SELECT 'a function with the owner''s rights, open to ' || role, p.oid::regprocedure::text
FROM pg_proc p
CROSS JOIN unnest(ARRAY['anon', 'authenticated']) AS role
WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
  AND has_function_privilege(role, p.oid, 'EXECUTE')
ORDER BY 1, 2;
