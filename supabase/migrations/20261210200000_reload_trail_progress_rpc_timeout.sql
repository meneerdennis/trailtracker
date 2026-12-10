ALTER FUNCTION public.calculate_trail_progress(double precision)
  SET statement_timeout = '55s';

NOTIFY pgrst, 'reload config';
