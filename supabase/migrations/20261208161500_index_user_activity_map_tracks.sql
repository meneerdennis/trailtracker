CREATE INDEX IF NOT EXISTS user_activities_user_tracks_started_at_idx
  ON public.user_activities (
    user_id,
    started_at DESC NULLS LAST,
    id ASC
  )
  WHERE track_geojson IS NOT NULL;
