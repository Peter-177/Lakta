-- READ ONLY. It changes nothing. AI-authored (Claude Code), feature 009.
-- Lists the functions, constraints, indexes, triggers and row level security of the
-- "public" schema, one per line, to compare a database with the migration files.
-- A function body is shown as a fingerprint that ignores spaces and line ends.
-- Expected for migrations 001 to 012: expected_001_012.txt, beside this file.
WITH item AS (
  SELECT 'function' AS kind,
         p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name,
         'body=' || md5(regexp_replace(p.prosrc, '\s+', '', 'g'))
           || ' definer=' || p.prosecdef
           || ' config=' || COALESCE(array_to_string(p.proconfig, ';'), '-')
           || ' anon=' || has_function_privilege('anon', p.oid, 'EXECUTE')
           || ' authenticated=' || has_function_privilege('authenticated', p.oid, 'EXECUTE')
           || ' service_role=' || has_function_privilege('service_role', p.oid, 'EXECUTE') AS definition
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    -- Leaves out the functions that an extension brought.
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')

  UNION ALL
  SELECT 'constraint', c.conrelid::regclass::text || '.' || c.conname, pg_get_constraintdef(c.oid)
  FROM pg_constraint c
  WHERE c.connamespace = 'public'::regnamespace
    AND c.conrelid <> 0
    -- Newer servers also list NOT NULL here; older ones do not.
    AND c.contype <> 'n'

  UNION ALL
  SELECT 'index', i.tablename || '.' || i.indexname, i.indexdef
  FROM pg_indexes i
  WHERE i.schemaname = 'public'

  UNION ALL
  SELECT 'trigger', t.tgrelid::regclass::text || '.' || t.tgname,
         'enabled=' || t.tgenabled::text || ' ' || pg_get_triggerdef(t.oid)
  FROM pg_trigger t
  JOIN pg_class r ON r.oid = t.tgrelid
  WHERE r.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal

  UNION ALL
  SELECT 'row security', r.relname, 'enabled=' || r.relrowsecurity
  FROM pg_class r
  WHERE r.relnamespace = 'public'::regnamespace AND r.relkind = 'r'
)
SELECT kind || ' | ' || name || ' | ' || definition AS line
FROM item
ORDER BY kind COLLATE "C", name COLLATE "C";
