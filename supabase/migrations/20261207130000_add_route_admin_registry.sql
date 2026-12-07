ALTER TABLE public.routes
ADD COLUMN IF NOT EXISTS osm_relation_id bigint;

UPDATE public.routes AS route
SET osm_relation_id = registry.osm_relation_id
FROM (
  VALUES
    ('gr5', 4580796),
    ('munich-venice', 1736379),
    ('e1', 371743),
    ('e2', 1956169),
    ('e3', 1175707),
    ('e4', 371740),
    ('e5', 300393),
    ('e6', 1254350),
    ('e7', 3073965),
    ('e8', 1175728),
    ('e9', 1254604),
    ('e10', 165997),
    ('e11', 1175710),
    ('e12', 3992585),
    ('eisenach-budapest', 2129520),
    ('north-sea-trail', 1956134),
    ('via-alpina', 285633),
    ('via-francigena', 11860709),
    ('via-romea-germanica', 9204501),
    ('way-to-assisi', 2048968)
) AS registry(slug, osm_relation_id)
WHERE route.slug = registry.slug
  AND route.osm_relation_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS routes_osm_relation_id_unique
ON public.routes (osm_relation_id)
WHERE osm_relation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.route_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.route_admins ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.route_admins FROM anon, authenticated;
GRANT ALL ON TABLE public.route_admins TO service_role;
