DO $$
DECLARE
  job_id bigint;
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

  FOR job_id IN
    SELECT jobid
    FROM cron.job
    WHERE cron.job.jobname = 'trailtracker-route-sync-gr5'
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
        body := '{"slug":"gr5"}'::jsonb,
        timeout_milliseconds := 180000
      );
    $command$,
    edge_function_url
  );

  PERFORM cron.schedule(
    'trailtracker-route-sync-gr5',
    '0 3 13 * *',
    job_command
  );
END
$$;
