ALTER TABLE public.loan_applications
ADD COLUMN IF NOT EXISTS decision_rationale text;