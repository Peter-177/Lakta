-- Seed data for local development
-- Apply via: npx supabase db reset  (runs migrations then this seed)

-- ============================================================
-- Studio
-- ============================================================
INSERT INTO studios (id, name, timezone, deposit_egp, instapay_destination)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Lakta Media Production',
  'Africa/Cairo',
  200,
  '@lakta.studio'
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- Operating schedule: Sat–Thu open (days 6,0,1,2,3,4); Friday closed (day 5 omitted)
-- ============================================================
INSERT INTO studio_schedules (studio_id, day_of_week, open_time_cairo, close_time_cairo, is_active)
VALUES
  ('00000000-0000-0000-0000-000000000001', 0, '08:00', '04:00', true),  -- Sunday
  ('00000000-0000-0000-0000-000000000001', 1, '08:00', '04:00', true),  -- Monday
  ('00000000-0000-0000-0000-000000000001', 2, '08:00', '04:00', true),  -- Tuesday
  ('00000000-0000-0000-0000-000000000001', 3, '08:00', '04:00', true),  -- Wednesday
  ('00000000-0000-0000-0000-000000000001', 4, '08:00', '04:00', true),  -- Thursday
  ('00000000-0000-0000-0000-000000000001', 5, '08:00', '04:00', false), -- Friday (closed)
  ('00000000-0000-0000-0000-000000000001', 6, '08:00', '04:00', true)   -- Saturday
ON CONFLICT (studio_id, day_of_week) DO NOTHING;
