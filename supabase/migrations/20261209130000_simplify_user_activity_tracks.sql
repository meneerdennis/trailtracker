ALTER TABLE public.user_activities
  ADD COLUMN IF NOT EXISTS track_geojson_simplified jsonb;

CREATE OR REPLACE FUNCTION public.set_user_activity_simplified_track()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  original_geometry extensions.geometry;
  simplified_geometry extensions.geometry;
BEGIN
  IF NEW.track_geojson IS NULL THEN
    NEW.track_geojson_simplified := NULL;
  ELSE
    original_geometry := extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON(NEW.track_geojson::text),
      4326
    );
    simplified_geometry := extensions.ST_Transform(
      extensions.ST_Simplify(
        extensions.ST_Transform(original_geometry, 3857),
        15
      ),
      4326
    );

    IF extensions.ST_NPoints(simplified_geometry) < 2 THEN
      simplified_geometry := original_geometry;
    END IF;

    NEW.track_geojson_simplified :=
      extensions.ST_AsGeoJSON(simplified_geometry, 6)::jsonb;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER user_activities_simplify_track
  BEFORE INSERT OR UPDATE OF track_geojson, track_geojson_simplified
  ON public.user_activities
  FOR EACH ROW
  EXECUTE FUNCTION public.set_user_activity_simplified_track();

UPDATE public.user_activities
SET track_geojson_simplified = NULL
WHERE track_geojson IS NOT NULL
  AND track_geojson_simplified IS NULL;
