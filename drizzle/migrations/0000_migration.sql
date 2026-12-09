CREATE TABLE public.sie_states (
  id text PRIMARY KEY,
  version integer NOT NULL DEFAULT 0,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.sie_states TO service_role;
ALTER TABLE public.sie_states ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.sie_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  sim_time bigint NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.sie_snapshots TO service_role;
ALTER TABLE public.sie_snapshots ENABLE ROW LEVEL SECURITY;
CREATE INDEX sie_snapshots_created_idx ON public.sie_snapshots (created_at DESC);