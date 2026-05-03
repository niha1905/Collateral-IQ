import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { AppShell } from "@/components/app/AppShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { runValuation, runDecision } from "@/lib/engine/valuation";
import { geocodeAddress } from "@/lib/geocode";
import { fetchMlPrediction, mergeMlValuation } from "@/lib/mlPrediction";
import { Paperclip, X } from "lucide-react";

const schema = z.object({
  applicant_name: z.string().trim().min(1).max(120),
  monthly_income: z.coerce.number().positive(),
  pan: z.string().trim().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/i, "Invalid PAN").optional().or(z.literal("")),
  requested_amount: z.coerce.number().positive(),
  tenure_months: z.coerce.number().int().min(12).max(360),
  property_address: z.string().trim().min(5).max(300),
  property_city: z.string().trim().min(2).max(80),
  property_pincode: z.string().trim().regex(/^\d{6}$/, "6-digit pincode"),
  property_type: z.enum(["apartment", "villa", "plot", "commercial"]),
  property_size_sqft: z.coerce.number().positive(),
  property_age_years: z.coerce.number().int().min(0).max(100),
  monthly_rental: z.coerce.number().min(0).optional(),
  legal_docs_url: z.string().trim().url().optional().or(z.literal("")),
});

export default function Apply() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [form, setForm] = useState({
    applicant_name: "",
    monthly_income: "150000",
    pan: "",
    requested_amount: "5000000",
    tenure_months: "240",
    property_address: "",
    property_city: "Bangalore",
    property_pincode: "560034",
    property_type: "apartment",
    property_size_sqft: "1200",
    property_age_years: "5",
    monthly_rental: "0",
    legal_docs_url: "",
  });

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const onPickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    const allowed = picked.filter((f) => {
      const okType = /^(image\/|application\/pdf)/.test(f.type);
      const okSize = f.size <= 10 * 1024 * 1024; // 10 MB
      if (!okType) toast.error(`${f.name}: only images or PDF`);
      else if (!okSize) toast.error(`${f.name}: max 10 MB`);
      return okType && okSize;
    });
    setFiles((prev) => [...prev, ...allowed].slice(0, 8));
    e.target.value = "";
  };

  const removeFile = (idx: number) =>
    setFiles((prev) => prev.filter((_, i) => i !== idx));

  const submit = async () => {
    if (!user) { toast.error("Please sign in"); return; }
    const parsed = schema.safeParse(form);
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    const v = parsed.data;
    setBusy(true);

    try {
      // Server-side enrichment: geocode + live POI-derived comparables.
      // Falls back to direct browser geocoding if the edge function fails.
      let geo: { lat: number; lon: number } | null = null;
      try {
        const { data: enrich } = await supabase.functions.invoke("enrich-property", {
          body: {
            address: v.property_address,
            city: v.property_city,
            pincode: v.property_pincode,
            property_type: v.property_type,
            size_sqft: v.property_size_sqft,
          },
        });
        if (enrich?.latitude && enrich?.longitude) {
          geo = { lat: Number(enrich.latitude), lon: Number(enrich.longitude) };
        }
      } catch (err) {
        console.warn("enrich-property failed, falling back", err);
      }
      if (!geo) {
        geo = await geocodeAddress({
          address: v.property_address,
          city: v.property_city,
          pincode: v.property_pincode,
        });
      }

      // Pull comparables (now includes any freshly-inserted live rows)
      const { data: comps } = await supabase
        .from("comparables")
        .select("*")
        .or(`pincode.eq.${v.property_pincode},city.eq.${v.property_city}`);

      const baseValuation = runValuation({
        size_sqft: v.property_size_sqft,
        age_years: v.property_age_years,
        property_type: v.property_type,
        monthly_rental: v.monthly_rental,
        comps: (comps ?? []) as any,
      });
      const mlPrediction = await fetchMlPrediction({
        locality: v.property_address.split(",").map((part) => part.trim()).filter(Boolean).at(-1),
        property_address: v.property_address,
        property_type: v.property_type,
        property_size_sqft: v.property_size_sqft,
        property_age_years: v.property_age_years,
        latitude: geo?.lat ?? null,
        longitude: geo?.lon ?? null,
        comps: (comps ?? []) as any,
      });
      const valuation = mergeMlValuation(baseValuation, mlPrediction);

      const decision = runDecision({
        market_value: valuation.market_value,
        requested_amount: v.requested_amount,
        monthly_income: v.monthly_income,
        tenure_months: v.tenure_months,
        property_type: v.property_type,
        confidence_score: valuation.confidence_score,
        legal_risk_flag: false,
      });

      const { data: inserted, error } = await supabase
        .from("loan_applications")
        .insert({
          applicant_id: user.id,
          applicant_name: v.applicant_name,
          monthly_income: v.monthly_income,
          pan: v.pan || null,
          requested_amount: v.requested_amount,
          tenure_months: v.tenure_months,
          property_address: v.property_address,
          property_city: v.property_city,
          property_pincode: v.property_pincode,
          property_type: v.property_type,
          property_size_sqft: v.property_size_sqft,
          property_age_years: v.property_age_years,
          monthly_rental: v.monthly_rental || 0,
          legal_docs_url: v.legal_docs_url || null,
          latitude: geo?.lat ?? null,
          longitude: geo?.lon ?? null,
          circle_rate_per_sqft: valuation.circle_rate_per_sqft,
          market_value: valuation.market_value,
          distress_value: valuation.distress_value,
          resale_potential_index: valuation.resale_potential_index,
          time_to_liquidate_days: valuation.time_to_liquidate_days,
          confidence_score: valuation.confidence_score,
          comp_count: valuation.comp_count,
          status: "under_review",
          approved_amount: decision.status === "approved" ? decision.approved_amount : null,
          interest_rate: decision.status === "approved" ? decision.interest_rate : null,
          emi: decision.status === "approved" ? decision.emi : null,
          ltv_ratio: decision.ltv_ratio,
          decision_rationale: decision.rationale,
        })
        .select()
        .single();

      if (error) throw error;

      // Upload selected files to private bucket under <user>/<application>/<filename>
      const uploadedPaths: string[] = [];
      for (const file of files) {
        const safeName = file.name.replace(/[^\w.\-]+/g, "_");
        const path = `${user.id}/${inserted.id}/${Date.now()}-${safeName}`;
        const { error: upErr } = await supabase.storage
          .from("legal-docs")
          .upload(path, file, { contentType: file.type, upsert: false });
        if (upErr) {
          toast.error(`Upload failed: ${file.name}`);
        } else {
          uploadedPaths.push(path);
        }
      }
      if (uploadedPaths.length) {
        await supabase
          .from("loan_applications")
          .update({ legal_docs_paths: uploadedPaths })
          .eq("id", inserted.id);
      }

      await supabase.from("audit_logs").insert({
        application_id: inserted.id,
        actor_id: user.id,
        action: "application_submitted",
        details: { valuation, decision, file_count: uploadedPaths.length } as any,
      });

      toast.success("Application submitted & valued");
      nav(`/applications/${inserted.id}`);
    } catch (e: any) {
      toast.error(e.message ?? "Submission failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell>
      <div className="p-8 max-w-4xl space-y-6">
        <header>
          <p className="text-xs uppercase tracking-widest text-primary mb-2">Loan Origination</p>
          <h1 className="text-3xl font-semibold tracking-tight">New loan application</h1>
          <p className="text-muted-foreground mt-1">We'll geocode the property, pull nearby comparables, and run the valuation engine on submit.</p>
        </header>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base">Applicant & loan</CardTitle>
            <CardDescription>Basic KYC and the requested facility.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Applicant name"><Input value={form.applicant_name} onChange={(e) => set("applicant_name", e.target.value)} /></Field>
            <Field label="PAN (optional)"><Input value={form.pan} onChange={(e) => set("pan", e.target.value.toUpperCase())} maxLength={10} /></Field>
            <Field label="Monthly income (₹)"><Input type="number" value={form.monthly_income} onChange={(e) => set("monthly_income", e.target.value)} /></Field>
            <Field label="Requested loan (₹)"><Input type="number" value={form.requested_amount} onChange={(e) => set("requested_amount", e.target.value)} /></Field>
            <Field label="Tenure (months)"><Input type="number" value={form.tenure_months} onChange={(e) => set("tenure_months", e.target.value)} /></Field>
          </CardContent>
        </Card>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base">Collateral property</CardTitle>
            <CardDescription>Use a city/pincode with seeded comparables: Bangalore 560034 · Mumbai 400076 · Delhi 110048 · Pune 411014 · Hyderabad 500032.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Address" full><Textarea rows={2} value={form.property_address} onChange={(e) => set("property_address", e.target.value)} placeholder="Plot, street, locality" /></Field>
            <Field label="City"><Input value={form.property_city} onChange={(e) => set("property_city", e.target.value)} /></Field>
            <Field label="Pincode"><Input value={form.property_pincode} onChange={(e) => set("property_pincode", e.target.value)} maxLength={6} /></Field>
            <Field label="Property type">
              <Select value={form.property_type} onValueChange={(v) => set("property_type", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="apartment">Apartment</SelectItem>
                  <SelectItem value="villa">Villa</SelectItem>
                  <SelectItem value="plot">Plot</SelectItem>
                  <SelectItem value="commercial">Commercial</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Size (sqft)"><Input type="number" value={form.property_size_sqft} onChange={(e) => set("property_size_sqft", e.target.value)} /></Field>
            <Field label="Age (years)"><Input type="number" value={form.property_age_years} onChange={(e) => set("property_age_years", e.target.value)} /></Field>
            <Field label="Monthly rental (₹, if let out)"><Input type="number" value={form.monthly_rental} onChange={(e) => set("monthly_rental", e.target.value)} /></Field>
            <Field label="Legal docs URL (optional)"><Input value={form.legal_docs_url} onChange={(e) => set("legal_docs_url", e.target.value)} placeholder="https://..." /></Field>
            <Field label="Upload legal docs / property images" full>
              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer rounded-md border border-dashed border-border bg-background/40 px-4 py-3 text-sm text-muted-foreground hover:border-primary hover:text-foreground transition">
                  <Paperclip className="h-4 w-4" />
                  <span>Click to attach PDFs or images (max 10 MB each, 8 files)</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf"
                    onChange={onPickFiles}
                    className="hidden"
                  />
                </label>
                {files.length > 0 && (
                  <ul className="space-y-1">
                    {files.map((f, i) => (
                      <li
                        key={i}
                        className="flex items-center justify-between rounded-md border border-border bg-background/40 px-3 py-2 text-xs"
                      >
                        <span className="truncate">
                          {f.name}{" "}
                          <span className="text-muted-foreground">
                            · {(f.size / 1024).toFixed(0)} KB
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeFile(i)}
                          className="text-muted-foreground hover:text-destructive"
                          aria-label="Remove"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Field>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button onClick={submit} disabled={busy} size="lg">
            {busy ? "Valuing & submitting…" : "Submit application"}
          </Button>
        </div>
      </div>
    </AppShell>
  );
}

function Field({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={full ? "md:col-span-2 space-y-1.5" : "space-y-1.5"}>
      <Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
