
-- Roles enum + table (separate from profiles to avoid privilege escalation)
CREATE TYPE public.app_role AS ENUM ('customer', 'dsa', 'underwriter', 'admin');

CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, role)
);

-- Security definer to avoid RLS recursion
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role app_role)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE OR REPLACE FUNCTION public.has_any_role(_user_id UUID, _roles app_role[])
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = ANY(_roles))
$$;

-- Auto-create profile + default 'customer' role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'customer');
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Loan applications
CREATE TABLE public.loan_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  applicant_name TEXT NOT NULL,
  monthly_income NUMERIC NOT NULL,
  pan TEXT,
  requested_amount NUMERIC NOT NULL,
  tenure_months INTEGER NOT NULL DEFAULT 240,

  -- Property
  property_address TEXT NOT NULL,
  property_city TEXT NOT NULL,
  property_pincode TEXT NOT NULL,
  property_type TEXT NOT NULL, -- apartment / villa / plot / commercial
  property_size_sqft NUMERIC NOT NULL,
  property_age_years INTEGER NOT NULL DEFAULT 0,
  monthly_rental NUMERIC DEFAULT 0,
  legal_docs_url TEXT,
  latitude NUMERIC,
  longitude NUMERIC,

  -- Valuation engine output
  circle_rate_per_sqft NUMERIC,
  market_value NUMERIC,
  distress_value NUMERIC,
  resale_potential_index NUMERIC, -- 0-100
  time_to_liquidate_days INTEGER,
  confidence_score NUMERIC, -- 0-100
  comp_count INTEGER DEFAULT 0,

  -- Underwriter
  status TEXT NOT NULL DEFAULT 'submitted', -- submitted / under_review / approved / rejected
  underwriter_notes TEXT,
  legal_risk_flag BOOLEAN DEFAULT false,
  manual_value_override NUMERIC,

  -- Decision engine
  approved_amount NUMERIC,
  interest_rate NUMERIC,
  emi NUMERIC,
  ltv_ratio NUMERIC,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_loan_apps_applicant ON public.loan_applications(applicant_id);
CREATE INDEX idx_loan_apps_status ON public.loan_applications(status);

-- Comparables seed (sale + rent listings + POI density per pincode)
CREATE TABLE public.comparables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city TEXT NOT NULL,
  pincode TEXT NOT NULL,
  locality TEXT,
  property_type TEXT NOT NULL,
  listing_kind TEXT NOT NULL, -- sale / rent
  size_sqft NUMERIC NOT NULL,
  age_years INTEGER DEFAULT 0,
  price NUMERIC NOT NULL, -- total sale price OR monthly rent
  price_per_sqft NUMERIC,
  latitude NUMERIC,
  longitude NUMERIC,
  poi_score NUMERIC DEFAULT 50, -- 0-100 infra density
  source TEXT DEFAULT 'seed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_comps_pincode ON public.comparables(pincode);
CREATE INDEX idx_comps_city ON public.comparables(city);

-- Audit logs
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID REFERENCES public.loan_applications(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id),
  action TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_app ON public.audit_logs(application_id);

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER trg_loan_apps_updated
  BEFORE UPDATE ON public.loan_applications
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comparables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "Profiles viewable by self or staff" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.has_any_role(auth.uid(), ARRAY['underwriter','admin']::app_role[]));
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid());

-- user_roles policies
CREATE POLICY "Users see own roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins manage roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- loan_applications policies
CREATE POLICY "Applicants see own apps; staff see all" ON public.loan_applications
  FOR SELECT TO authenticated
  USING (
    applicant_id = auth.uid()
    OR public.has_any_role(auth.uid(), ARRAY['underwriter','admin','dsa']::app_role[])
  );
CREATE POLICY "Anyone signed in can create app for self" ON public.loan_applications
  FOR INSERT TO authenticated
  WITH CHECK (applicant_id = auth.uid() OR public.has_any_role(auth.uid(), ARRAY['dsa','admin']::app_role[]));
CREATE POLICY "Underwriters/admins update apps" ON public.loan_applications
  FOR UPDATE TO authenticated
  USING (public.has_any_role(auth.uid(), ARRAY['underwriter','admin']::app_role[]));

-- comparables: read for all signed-in
CREATE POLICY "Comps readable" ON public.comparables
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins write comps" ON public.comparables
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- audit_logs policies
CREATE POLICY "Audit viewable by staff or applicant" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    public.has_any_role(auth.uid(), ARRAY['underwriter','admin']::app_role[])
    OR EXISTS (SELECT 1 FROM public.loan_applications la WHERE la.id = application_id AND la.applicant_id = auth.uid())
  );
CREATE POLICY "Authenticated insert audit" ON public.audit_logs
  FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid());
