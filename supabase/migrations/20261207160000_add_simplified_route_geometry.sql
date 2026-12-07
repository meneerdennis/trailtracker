ALTER TABLE public.route_versions
  ADD COLUMN IF NOT EXISTS map_geometry_geojson jsonb;

WITH route_geometries AS (
  SELECT
    id,
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON(geometry_geojson::text),
      4326
    ) AS geometry
  FROM public.route_versions
  WHERE geometry_geojson IS NOT NULL
)
UPDATE public.route_versions AS version
SET map_geometry_geojson = extensions.ST_AsGeoJSON(
  extensions.ST_Transform(
    extensions.ST_Simplify(
      extensions.ST_Transform(route_geometries.geometry, 3857),
      25
    ),
    4326
  ),
  6
)::jsonb
FROM route_geometries
WHERE version.id = route_geometries.id;

CREATE INDEX IF NOT EXISTS route_versions_current_route_id_idx
  ON public.route_versions (route_id)
  WHERE is_current = true;
