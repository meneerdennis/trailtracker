CREATE OR REPLACE FUNCTION public.calculate_trail_progress(p_tolerance_m double precision)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING ERRCODE = '28000';
  END IF;

  IF p_tolerance_m IS NULL OR p_tolerance_m <= 0 OR p_tolerance_m > 2000 THEN
    RAISE EXCEPTION 'Trail matching tolerance must be between 0 and 2000 meters.'
      USING ERRCODE = '22023';
  END IF;

  WITH route_geometries AS (
    SELECT
      route.id AS route_id,
      route.name AS route_name,
      extensions.ST_Transform(
        extensions.ST_SetSRID(
          extensions.ST_GeomFromGeoJSON(version.map_geometry_geojson::text),
          4326
        ),
        3857
      ) AS route_geom
    FROM public.routes AS route
    JOIN public.route_versions AS version
      ON version.route_id = route.id
     AND version.is_current = true
    WHERE version.map_geometry_geojson IS NOT NULL
  ),
  activity_source_geometries AS MATERIALIZED (
    SELECT
      activity.id AS activity_id,
      extensions.ST_SetSRID(
        extensions.ST_GeomFromGeoJSON(activity.track_geojson_simplified::text),
        4326
      ) AS source_geom
    FROM public.user_activities AS activity
    WHERE activity.user_id = auth.uid()
      AND activity.track_geojson IS NOT NULL
      AND activity.track_geojson_simplified IS NOT NULL
  ),
  activity_geometries AS MATERIALIZED (
    SELECT
      activity_id,
      extensions.ST_Transform(source_geom, 3857) AS track_geom,
      COS(RADIANS(GREATEST(
        ABS(extensions.ST_YMin(extensions.ST_Envelope(source_geom))),
        ABS(extensions.ST_YMax(extensions.ST_Envelope(source_geom)))
      ))) AS min_ground_scale
    FROM activity_source_geometries
  ),
  candidate_activity_routes AS MATERIALIZED (
    SELECT
      activity.activity_id,
      route.route_id,
      route.route_name,
      route.route_geom
    FROM activity_geometries AS activity
    JOIN route_geometries AS route
      ON extensions.ST_DWithin(
        route.route_geom,
        activity.track_geom,
        p_tolerance_m / GREATEST(activity.min_ground_scale, 0.01)
      )
  ),
  eligible_activities AS MATERIALIZED (
    SELECT DISTINCT activity_id
    FROM candidate_activity_routes
  ),
  activity_segments AS MATERIALIZED (
    SELECT
      activity.activity_id,
      segment.path AS segment_path,
      segment.geom AS segment_geom,
      extensions.ST_Length(segment.geom) AS projected_length_m,
      COS(RADIANS(extensions.ST_Y(extensions.ST_Transform(
        extensions.ST_LineInterpolatePoint(segment.geom, 0.5), 4326
      )))) AS ground_scale
    FROM eligible_activities AS eligible
    JOIN activity_geometries AS activity USING (activity_id)
    CROSS JOIN LATERAL extensions.ST_DumpSegments(activity.track_geom) AS segment
    WHERE extensions.ST_Length(segment.geom) > 0
  ),
  samples AS MATERIALIZED (
    SELECT
      activity_id,
      segment_path,
      sample_index,
      projected_length_m * ground_scale / sample_count AS sample_length_m,
      extensions.ST_LineInterpolatePoint(
        segment_geom,
        (sample_index + 0.5)::double precision / sample_count
      ) AS sample_geom
    FROM activity_segments
    CROSS JOIN LATERAL (
      SELECT GREATEST(
        1,
        CEIL(projected_length_m * ground_scale / 25.0)::integer
      ) AS sample_count
    ) AS counts
    CROSS JOIN LATERAL generate_series(0, sample_count - 1)
      AS generated_samples(sample_index)
  ),
  route_matches AS MATERIALIZED (
    SELECT
      candidate.route_id,
      candidate.route_name,
      sample.activity_id,
      sample.segment_path,
      sample.sample_index,
      sample.sample_length_m
    FROM samples AS sample
    JOIN candidate_activity_routes AS candidate
      ON candidate.activity_id = sample.activity_id
     AND extensions.ST_DWithin(
       candidate.route_geom,
       sample.sample_geom,
       p_tolerance_m / COS(RADIANS(extensions.ST_Y(extensions.ST_Transform(
         sample.sample_geom, 4326
       ))))
     )
  ),
  route_distances AS (
    SELECT route_id, route_name, SUM(sample_length_m) AS distance_m
    FROM route_matches
    GROUP BY route_id, route_name
  ),
  total_distance AS (
    SELECT COALESCE(SUM(sample_length_m), 0) AS distance_m
    FROM (
      SELECT DISTINCT activity_id, segment_path, sample_index, sample_length_m
      FROM route_matches
    ) AS matched_samples
  )
  SELECT jsonb_build_object(
    'totalDistanceM', total_distance.distance_m,
    'matchedRoutes', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', route_id,
            'name', route_name,
            'distanceM', distance_m
          )
          ORDER BY distance_m DESC, route_name
        )
        FROM route_distances
        WHERE distance_m > 0
      ),
      '[]'::jsonb
    )
  )
  INTO result
  FROM total_distance;

  RETURN result;
END;
$$;
