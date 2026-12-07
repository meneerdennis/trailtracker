CREATE TABLE IF NOT EXISTS public.user_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  source_id text NOT NULL,
  source_file text,
  name text NOT NULL,
  activity_type text NOT NULL,
  started_at timestamptz,
  distance_m double precision CHECK (distance_m IS NULL OR distance_m >= 0),
  moving_time_seconds integer CHECK (moving_time_seconds IS NULL OR moving_time_seconds >= 0),
  elapsed_time_seconds integer CHECK (elapsed_time_seconds IS NULL OR elapsed_time_seconds >= 0),
  elevation_gain_m double precision CHECK (elevation_gain_m IS NULL OR elevation_gain_m >= 0),
  track_geojson jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, source_id)
);

CREATE INDEX IF NOT EXISTS user_activities_user_started_at_idx
  ON public.user_activities (user_id, started_at DESC);

ALTER TABLE public.user_activities ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read their own activities"
  ON public.user_activities FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own activities"
  ON public.user_activities FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own activities"
  ON public.user_activities FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE ON public.user_activities TO authenticated;
