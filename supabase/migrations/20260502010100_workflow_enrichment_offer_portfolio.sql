ALTER TABLE public.loan_applications
  ADD COLUMN IF NOT EXISTS employment_type TEXT,
  ADD COLUMN IF NOT EXISTS kyc_document_url TEXT,
  ADD COLUMN IF NOT EXISTS kyc_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS income_verification_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS property_image_url TEXT,
  ADD COLUMN IF NOT EXISTS enrichment_status TEXT DEFAULT 'thin_data',
  ADD COLUMN IF NOT EXISTS city_tier TEXT,
  ADD COLUMN IF NOT EXISTS benchmark_value_source TEXT,
  ADD COLUMN IF NOT EXISTS avg_poi_score NUMERIC,
  ADD COLUMN IF NOT EXISTS infrastructure_grade TEXT,
  ADD COLUMN IF NOT EXISTS sale_listing_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rent_listing_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS demand_supply_score NUMERIC,
  ADD COLUMN IF NOT EXISTS micro_market_trend NUMERIC,
  ADD COLUMN IF NOT EXISTS data_quality_score NUMERIC,
  ADD COLUMN IF NOT EXISTS risk_flags TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS key_drivers TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS enrichment_sources TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS offer_terms JSONB,
  ADD COLUMN IF NOT EXISTS portfolio_last_marked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS portfolio_stress_flag BOOLEAN DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_loan_apps_city_tier ON public.loan_applications(city_tier);
CREATE INDEX IF NOT EXISTS idx_loan_apps_portfolio_marked ON public.loan_applications(portfolio_last_marked_at);
