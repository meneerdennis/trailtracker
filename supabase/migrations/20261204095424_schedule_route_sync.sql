CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
DECLARE
  route_slug text;
  job_id bigint;
  run_day integer := 1;
  job_name text;
  job_command text;
  edge_function_url constant text :=
    'https://wgabhmyssdnqdoepspgj.supabase.co/functions/v1/sync-gr-routes';
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM vault.decrypted_secrets
    WHERE name = 'trailtracker_sync_secret'
  ) THEN
    RAISE EXCEPTION 'Create the trailtracker_sync_secret Vault secret before applying this migration.';
  END IF;

  FOREACH route_slug IN ARRAY ARRAY[
    'e1', 'e2', 'e3', 'e4', 'e5', 'e6',
    'e7', 'e8', 'e9', 'e10', 'e11', 'e12'
  ] LOOP
    job_name := 'trailtracker-route-sync-' || route_slug;

    FOR job_id IN
      SELECT jobid
      FROM cron.job
      WHERE cron.job.jobname = job_name
    LOOP
      PERFORM cron.unschedule(job_id);
    END LOOP;

    job_command := format(
      $command$
        SELECT net.http_post(
          url := %L,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-sync-secret', (
              SELECT decrypted_secret
              FROM vault.decrypted_secrets
              WHERE name = 'trailtracker_sync_secret'
            )
          ),
          body := %L::jsonb,
          timeout_milliseconds := 180000
        );
      $command$,
      edge_function_url,
      jsonb_build_object('slug', route_slug)::text
    );

    PERFORM cron.schedule(
      job_name,
      format('0 3 %s * *', run_day),
      job_command
    );
    run_day := run_day + 1;
  END LOOP;
END
$$;
