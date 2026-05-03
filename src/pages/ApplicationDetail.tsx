import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { AppShell } from "@/components/app/AppShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { geocodeAddress } from "@/lib/geocode";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { inr, runDecision, runValuation } from "@/lib/engine/valuation";
import { PropertyMap } from "@/components/app/PropertyMap";
import { StatusBadge } from "./Dashboard";
import { toast } from "sonner";
import { AlertTriangle, FileText, Image as ImageIcon, MapPin, ShieldAlert, TrendingUp } from "lucide-react";

export default function ApplicationDetail() {
  const { id } = useParams();
  const { user, hasAny } = useAuth();
  const canReview = hasAny(["underwriter", "admin"]);

  const [app, setApp] = useState<any | null>(null);
  const [comps, setComps] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [fileLinks, setFileLinks] = useState<{ path: string; name: string; url: string; isImage: boolean }[]>([]);
  const [override, setOverride] = useState("");
  const [notes, setNotes] = useState("");
  const [legalRisk, setLegalRisk] = useState(false);
  const [rationale, setRationale] = useState("");
  const [lastDecision, setLastDecision] = useState<ReturnType<typeof runDecision> | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data: a } = await supabase.from("loan_applications").select("*").eq("id", id!).maybeSingle();
    if (!a) return;
    setApp(a);
    setOverride(a.manual_value_override?.toString() ?? "");
    setNotes(a.underwriter_notes ?? "");
    setLegalRisk(!!a.legal_risk_flag);
    setRationale(a.decision_rationale ?? "");
    const { data: c } = await supabase.from("comparables").select("*")
      .or(`pincode.eq.${a.property_pincode},city.eq.${a.property_city}`).limit(40);
    setComps(c ?? []);
    const { data: log } = await supabase.from("audit_logs").select("*").eq("application_id", id!).order("created_at", { ascending: false });
    setAudit(log ?? []);

    const paths: string[] = a.legal_docs_paths ?? [];
    if (paths.length) {
      const { data: signed } = await supabase.storage
        .from("legal-docs")
        .createSignedUrls(paths, 3600);
      setFileLinks(
        (signed ?? []).map((s, i) => {
          const path = paths[i];
          const name = path.split("/").pop() ?? path;
          return {
            path,
            name,
            url: s.signedUrl ?? "",
            isImage: /\.(png|jpe?g|gif|webp|avif)$/i.test(name),
          };
        }),
      );
    } else {
      setFileLinks([]);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  const geoComps = useMemo(() => comps.filter((x) => x.latitude != null && x.longitude != null), [comps]);

  const center = useMemo(() => {
    if (app?.latitude && app?.longitude) return { lat: Number(app.latitude), lon: Number(app.longitude) };
    if (!geoComps.length) return null;
    const lat = geoComps.reduce((s, c) => s + Number(c.latitude), 0) / geoComps.length;
    const lon = geoComps.reduce((s, c) => s + Number(c.longitude), 0) / geoComps.length;
    return { lat, lon };
  }, [app, geoComps]);

  const valuation = useMemo(() => {
    if (!app) return null;
    return runValuation({
      size_sqft: Number(app.property_size_sqft),
      age_years: Number(app.property_age_years),
      property_type: app.property_type,
      monthly_rental: Number(app.monthly_rental),
      comps: comps as any,
    });
  }, [app, comps]);

  // If subject lat/lng is missing, try to enrich on-demand (one-shot)
  const enrichNow = async () => {
    if (!app) return;
    setBusy(true);
    try {
      let geo: { lat: number; lon: number } | null = null;
      let fallbackLabel = "";

      try {
        console.log("🔍 Attempting server-side enrichment...");
        const { data } = await supabase.functions.invoke("enrich-property", {
          body: {
            address: app.property_address,
            city: app.property_city,
            pincode: app.property_pincode,
            property_type: app.property_type,
          },
        });
        if (data?.latitude && data?.longitude) {
          geo = { lat: Number(data.latitude), lon: Number(data.longitude) };
          console.log("📍 Geocoded via server:", geo);
          if (data?.comps) {
            setComps(prev => [...(data.comps || []), ...prev]);
          }
          toast.success(`Geocoded · ${data.comps_added ?? 0} live comps added`);
        } else {
          console.warn("⚠️ No geo data in response:", data);
        }
      } catch (error) {
        console.error("❌ enrich-property failed:", error);
      }

      if (!geo) {
        console.log("Attempting client-side fallback geocoding...");
        const fallback = await geocodeAddress({
          address: app.property_address,
          city: app.property_city,
          pincode: app.property_pincode,
        });
        console.log("Fallback response:", fallback);
        if (fallback) {
          geo = fallback;
          fallbackLabel = "via fallback geocoding";
          console.log("Geocoded via fallback:", geo);
          
          // Retry enrichment with known coordinates to fetch comps
          console.log("🔄 Retrying server-side enrichment with known coordinates...");
          try {
            const { data: retryData } = await supabase.functions.invoke("enrich-property", {
              body: {
                address: app.property_address,
                city: app.property_city,
                pincode: app.property_pincode,
                property_type: app.property_type,
                latitude: geo.lat,
                longitude: geo.lon,
              },
            });
            console.log("✅ Retry enrichment response:", retryData);
            if (retryData?.comps) {
              setComps(prev => [...(retryData.comps || []), ...prev]);
            }
            if (retryData?.comps_added) {
              toast.success(`${retryData.comps_added} live comps added after fallback`);
            }
          } catch (retryError) {
            console.error("❌ Retry enrichment failed:", retryError);
          }
        } else {
          console.error("Fallback geocoding returned null");
        }
      }

      if (geo) {
        console.log("Saving coordinates to database:", geo);
        await supabase.from("loan_applications")
          .update({ latitude: geo.lat, longitude: geo.lon })
          .eq("id", app.id);
        toast.success(`Geocoded ${fallbackLabel}`.trim());
        await load();
      } else {
        console.error("All geocoding attempts failed");
        toast.error("Could not geocode address");
      }
    } finally { setBusy(false); }
  };

  const recompute = async (newStatus?: "approved" | "rejected") => {
    if (!app || !user) return;
    setBusy(true);
    const effectiveValue = override ? Number(override) : Number(app.market_value);
    const decision = runDecision({
      market_value: effectiveValue,
      requested_amount: Number(app.requested_amount),
      monthly_income: Number(app.monthly_income),
      tenure_months: Number(app.tenure_months),
      property_type: app.property_type,
      confidence_score: Number(app.confidence_score),
      legal_risk_flag: legalRisk,
    });

    const status = newStatus ?? (decision.status === "approved" ? "approved" : "rejected");
    setLastDecision(decision);
    // If the underwriter has not edited the rationale, refresh it from the engine.
    const finalRationale = rationale && rationale !== app.decision_rationale
      ? rationale
      : decision.rationale;
    setRationale(finalRationale);

    const { error } = await supabase.from("loan_applications").update({
      manual_value_override: override ? Number(override) : null,
      underwriter_notes: notes,
      legal_risk_flag: legalRisk,
      approved_amount: status === "approved" ? decision.approved_amount : null,
      interest_rate: status === "approved" ? decision.interest_rate : null,
      emi: status === "approved" ? decision.emi : null,
      ltv_ratio: decision.ltv_ratio,
      decision_rationale: finalRationale,
      status,
    }).eq("id", app.id);

    if (error) { toast.error(error.message); setBusy(false); return; }

    await supabase.from("audit_logs").insert({
      application_id: app.id,
      actor_id: user.id,
      action: newStatus ? `status_${newStatus}` : "underwriter_recompute",
      details: { decision, override: override || null, legalRisk, notes, rationale: finalRationale } as any,
    });

    toast.success(`Updated → ${status}`);
    setBusy(false);
    load();
  };

  const saveRationale = async () => {
    if (!app || !user) return;
    setBusy(true);
    const { error } = await supabase.from("loan_applications")
      .update({ decision_rationale: rationale })
      .eq("id", app.id);
    if (error) { toast.error(error.message); setBusy(false); return; }
    await supabase.from("audit_logs").insert({
      application_id: app.id,
      actor_id: user.id,
      action: "rationale_edited",
      details: { rationale } as any,
    });
    toast.success("Rationale saved");
    setBusy(false);
    load();
  };

  // Live preview of what the engine would produce right now (without saving)
  const previewDecision = useMemo(() => {
    if (!app) return null;
    const effectiveValue = override ? Number(override) : Number(app.market_value);
    if (!effectiveValue) return null;
    return runDecision({
      market_value: effectiveValue,
      requested_amount: Number(app.requested_amount),
      monthly_income: Number(app.monthly_income),
      tenure_months: Number(app.tenure_months),
      property_type: app.property_type,
      confidence_score: Number(app.confidence_score),
      legal_risk_flag: legalRisk,
    });
  }, [app, override, legalRisk]);

  if (!app) return <AppShell><div className="p-8 text-muted-foreground">Loading…</div></AppShell>;

  const riskTier = app.confidence_score >= 75 && !app.legal_risk_flag ? "low"
    : app.confidence_score >= 55 ? "medium" : "high";

  return (
    <AppShell>
      <div className="p-8 space-y-6 max-w-7xl">
        <header className="flex items-end justify-between gap-6">
          <div>
            <p className="text-xs uppercase tracking-widest text-primary mb-2">Application · {app.id.slice(0, 8)}</p>
            <h1 className="text-3xl font-semibold tracking-tight">{app.applicant_name}</h1>
            <p className="text-muted-foreground mt-1 flex items-center gap-2">
              <MapPin className="h-4 w-4" /> {app.property_address}, {app.property_city} {app.property_pincode}
            </p>
          </div>
          <StatusBadge status={app.status} />
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <KPI 
            label="Market value" 
            value={inr(valuation?.market_value ?? app.market_value)} 
            sub={valuation?.market_value_range ? `Range: ${inr(valuation.market_value_range[0])} – ${inr(valuation.market_value_range[1])}` : `Circle rate ₹${app.circle_rate_per_sqft}/sqft`} 
          />
          <KPI 
            label="Distress value" 
            value={inr(valuation?.distress_value ?? app.distress_value)} 
            sub={valuation?.distress_value_range ? `Range: ${inr(valuation.distress_value_range[0])} – ${inr(valuation.distress_value_range[1])}` : "Forced-sale haircut applied"} 
          />
          <KPI 
            label="Approved" 
            value={app.approved_amount ? inr(app.approved_amount) : "—"} 
            sub={app.emi ? `EMI ${inr(app.emi)} @ ${app.interest_rate}%` : "Pending decision"} 
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card style={{ background: "var(--gradient-card)" }} className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" /> Collateral & comparables</CardTitle>
              <CardDescription>{geoComps.length} geocoded comparable listings within radius</CardDescription>
            </CardHeader>
            <CardContent>
              {center ? (
                <PropertyMap
                  center={center}
                  comps={comps as any}
                  radiusKm={2}
                  resalePotentialIndex={app.resale_potential_index}
                />
              ) : (
                <div className="h-[360px] flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground border border-dashed border-border rounded-md">
                  <span>No geolocation available</span>
                  <Button size="sm" variant="secondary" onClick={enrichNow} disabled={busy}>
                    {busy ? "Enriching…" : "Geocode & fetch live comps"}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card style={{ background: "var(--gradient-card)" }}>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-primary" /> Collateral risk card</CardTitle>
              <CardDescription>Auto-computed by valuation engine</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Row label="Resale Potential Index">
                <div className="flex items-center gap-3">
                  <Progress value={app.resale_potential_index ?? 0} className="h-2" />
                  <span className="text-sm font-medium tabular-nums">{app.resale_potential_index}</span>
                </div>
              </Row>
              <Row label="Confidence">
                <div className="flex items-center gap-3">
                  <Progress value={app.confidence_score ?? 0} className="h-2" />
                  <span className="text-sm font-medium tabular-nums">{app.confidence_score}%</span>
                </div>
              </Row>
              <Row label="Time to liquidate">
                <span className="text-sm">
                  {valuation?.time_to_sell_range 
                    ? `${valuation.time_to_sell_range[0]} – ${valuation.time_to_sell_range[1]} days` 
                    : `${app.time_to_liquidate_days} days`}
                </span>
              </Row>
              <Row label="Comparables used"><span className="text-sm">{app.comp_count}</span></Row>
              <Row label="LTV requested"><span className="text-sm">{((app.requested_amount / app.market_value) * 100).toFixed(1)}%</span></Row>
              <Row label="Risk flags">
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {(valuation?.risk_flags ?? []).length === 0 && <span className="text-xs text-muted-foreground">No critical flags</span>}
                  {(valuation?.risk_flags ?? []).map(f => (
                    <Badge key={f} variant="secondary" className="text-[10px] bg-destructive/10 text-destructive border-destructive/20 uppercase tracking-tighter">
                      {f.replace(/_/g, " ")}
                    </Badge>
                  ))}
                </div>
              </Row>
              {(valuation?.key_drivers ?? []).length > 0 && (
                <Row label="Key drivers">
                  <div className="space-y-2 mt-1">
                    {valuation!.key_drivers.map(d => (
                      <div key={d.label} className="text-xs p-2 rounded border border-border/40 bg-background/30">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="font-semibold text-primary">{d.label}</span>
                          <span className={d.impact === "positive" ? "text-success" : "text-destructive"}>
                            {d.impact === "positive" ? "↑" : "↓"}
                          </span>
                        </div>
                        <div className="text-muted-foreground leading-relaxed">{d.detail}</div>
                      </div>
                    ))}
                  </div>
                </Row>
              )}
            </CardContent>
          </Card>
        </div>

        {canReview && (
          <Card style={{ background: "var(--gradient-card)" }}>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><TrendingUp className="h-4 w-4 text-primary" /> Underwriter actions</CardTitle>
              <CardDescription>Override valuation, mark legal risk, then run the decision engine.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs uppercase tracking-wider text-muted-foreground">Manual value override (₹)</Label>
                  <Input value={override} onChange={(e) => setOverride(e.target.value)} placeholder={String(app.market_value)} />
                </div>
                <div className="flex items-center gap-3 pt-6">
                  <Switch checked={legalRisk} onCheckedChange={setLegalRisk} id="legal" />
                  <Label htmlFor="legal" className="flex items-center gap-2 text-sm">
                    <AlertTriangle className="h-4 w-4 text-warning" /> Legal risk flag
                  </Label>
                </div>
              </div>
              <div>
                <Label className="text-xs uppercase tracking-wider text-muted-foreground">Notes</Label>
                <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observations, conditions, exceptions…" />
              </div>

              {previewDecision && (
                <div className="rounded-md border border-border/60 bg-background/40 p-3 space-y-2">
                  <div className="text-xs uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                    <span>Live decision preview</span>
                    <Badge variant="outline" className={
                      previewDecision.status === "approved"
                        ? "border-success/40 text-success bg-success/10"
                        : "border-destructive/40 text-destructive bg-destructive/10"
                    }>{previewDecision.status.toUpperCase()}</Badge>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                    {previewDecision.factors.map((f) => (
                      <div key={f.label} className="flex flex-col">
                        <span className="text-muted-foreground">{f.label}</span>
                        <span className="font-medium tabular-nums">{f.value}</span>
                      </div>
                    ))}
                  </div>
                  <div className="text-xs text-muted-foreground italic pt-1 border-t border-border/40">
                    {previewDecision.rationale}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setRationale(previewDecision.rationale)}
                    className="h-7"
                  >
                    Use this rationale
                  </Button>
                </div>
              )}

              <div>
                <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                  Decision rationale (editable, stored on the application)
                </Label>
                <Textarea
                  rows={4}
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="Auto-generated when you recompute, fully editable before save."
                />
                <div className="flex justify-end pt-2">
                  <Button size="sm" variant="outline" onClick={saveRationale} disabled={busy}>
                    Save rationale only
                  </Button>
                </div>
              </div>

              <div className="flex gap-3">
                <Button onClick={() => recompute()} disabled={busy} variant="secondary">Recompute decision</Button>
                <Button onClick={() => recompute("approved")} disabled={busy}>Approve</Button>
                <Button onClick={() => recompute("rejected")} disabled={busy} variant="destructive">Reject</Button>
              </div>
            </CardContent>
          </Card>
        )}

        {app.decision_rationale && !canReview && (
          <Card style={{ background: "var(--gradient-card)" }}>
            <CardHeader>
              <CardTitle className="text-base">Decision rationale</CardTitle>
              <CardDescription>Why this decision was made.</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm whitespace-pre-wrap">{app.decision_rationale}</p>
            </CardContent>
          </Card>
        )}

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader><CardTitle className="text-base">Audit log</CardTitle></CardHeader>
          <CardContent>
            {audit.length === 0 && <div className="text-sm text-muted-foreground">No actions yet.</div>}
            <ul className="space-y-2">
              {audit.map((a) => (
                <li key={a.id} className="text-xs flex items-center justify-between border-b border-border/40 pb-2">
                  <span className="font-mono text-primary">{a.action}</span>
                  <span className="text-muted-foreground">{new Date(a.created_at).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" /> Uploaded documents & images
            </CardTitle>
            <CardDescription>
              {fileLinks.length} file{fileLinks.length === 1 ? "" : "s"} attached by the applicant
              {app.legal_docs_url ? " · plus an external link" : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {app.legal_docs_url && (
              <a
                href={app.legal_docs_url}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-primary underline break-all"
              >
                {app.legal_docs_url}
              </a>
            )}

            {fileLinks.length === 0 && !app.legal_docs_url && (
              <div className="text-sm text-muted-foreground">No documents uploaded.</div>
            )}

            {fileLinks.length > 0 && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {fileLinks.map((f) => (
                  <a
                    key={f.path}
                    href={f.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group block rounded-md border border-border bg-background/40 overflow-hidden hover:border-primary transition"
                  >
                    <div className="aspect-square bg-muted/40 grid place-items-center overflow-hidden">
                      {f.isImage ? (
                        <img
                          src={f.url}
                          alt={f.name}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition"
                        />
                      ) : (
                        <FileText className="h-10 w-10 text-muted-foreground" />
                      )}
                    </div>
                    <div className="px-2 py-1.5 text-xs truncate flex items-center gap-1.5">
                      {f.isImage ? (
                        <ImageIcon className="h-3 w-3 text-muted-foreground shrink-0" />
                      ) : (
                        <FileText className="h-3 w-3 text-muted-foreground shrink-0" />
                      )}
                      <span className="truncate">{f.name}</span>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

function KPI({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card style={{ background: "var(--gradient-card)" }}>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-widest text-muted-foreground">{label}</div>
        <div className="text-2xl font-semibold mt-1 tracking-tight">{value}</div>
        {sub && <div className="text-xs text-muted-foreground mt-1">{sub}</div>}
      </CardContent>
    </Card>
  );
}
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}
