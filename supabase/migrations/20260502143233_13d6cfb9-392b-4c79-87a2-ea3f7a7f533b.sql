CREATE TABLE IF NOT EXISTS public.valuation_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.loan_applications(id) ON DELETE CASCADE,
  run_id uuid,
  source text NOT NULL DEFAULT 'scheduled',
  market_value numeric,
  distress_value numeric,
  resale_potential_index numeric,
  time_to_liquidate_days integer,
  confidence_score numeric,
  comp_count integer,
  ltv_ratio numeric,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS valuation_history_app_idx
  ON public.valuation_history (application_id, created_at DESC);

ALTER TABLE public.valuation_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "History viewable by applicant or staff"
ON public.valuation_history FOR SELECT
TO authenticated
USING (
  has_any_role(auth.uid(), ARRAY['underwriter'::app_role, 'admin'::app_role])
  OR EXISTS (
    SELECT 1 FROM public.loan_applications la
    WHERE la.id = valuation_history.application_id
      AND la.applicant_id = auth.uid()
  )
);

CREATE POLICY "Staff insert history"
ON public.valuation_history FOR INSERT
TO authenticated
WITH CHECK (has_any_role(auth.uid(), ARRAY['underwriter'::app_role, 'admin'::app_role]));

-- Extensions for scheduled HTTP calls
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;