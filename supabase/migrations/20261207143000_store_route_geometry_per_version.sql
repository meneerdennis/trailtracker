ALTER TABLE public.route_versions
  ADD COLUMN IF NOT EXISTS geometry_geojson jsonb,
  ADD COLUMN IF NOT EXISTS distance_m double precision,
  ADD COLUMN IF NOT EXISTS point_count integer;

UPDATE public.route_versions AS version
SET
  geometry_geojson = section_data.geometry_geojson,
  distance_m = section_data.distance_m,
  point_count = section_data.point_count
FROM (
  SELECT
    route_version_id,
    extensions.ST_AsGeoJSON(
      extensions.ST_Multi(
        extensions.ST_Collect(geom ORDER BY section_order)
      ),
      15
    )::jsonb AS geometry_geojson,
    COALESCE(SUM(distance_m), 0) AS distance_m,
    COALESCE(SUM(extensions.ST_NPoints(geom)), 0)::integer AS point_count
  FROM public.route_sections
  GROUP BY route_version_id
) AS section_data
WHERE version.id = section_data.route_version_id;

ALTER TABLE public.activity_matches
  DROP CONSTRAINT IF EXISTS activity_matches_route_section_id_fkey,
  DROP COLUMN IF EXISTS route_section_id;

DROP TABLE public.route_sections;
