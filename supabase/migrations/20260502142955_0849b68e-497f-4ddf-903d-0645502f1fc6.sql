-- Bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('legal-docs', 'legal-docs', false)
ON CONFLICT (id) DO NOTHING;

-- Add array column to track multiple uploaded files per application
ALTER TABLE public.loan_applications
ADD COLUMN IF NOT EXISTS legal_docs_paths text[] DEFAULT '{}'::text[];

-- Storage policies: files are stored under <user_id>/<application_id>/<filename>
CREATE POLICY "Applicants upload own files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'legal-docs'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Applicants view own files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'legal-docs'
  AND (
    auth.uid()::text = (storage.foldername(name))[1]
    OR public.has_any_role(auth.uid(), ARRAY['underwriter'::app_role, 'admin'::app_role])
  )
);

CREATE POLICY "Applicants delete own files"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'legal-docs'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Applicants update own files"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'legal-docs'
  AND auth.uid()::text = (storage.foldername(name))[1]
);