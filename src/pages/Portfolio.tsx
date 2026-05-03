import { useEffect, useState } from "react";
import { AppShell } from "@/components/app/AppShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { inr, runValuation } from "@/lib/engine/valuation";
import { toast } from "sonner";
import { Activity, CalendarClock, RefreshCw, TrendingDown } from "lucide-react";

export default function Portfolio() {
  const [apps, setApps] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [latestRun, setLatestRun] = useState<any | null>(null);

  const load = async () => {
    const { data } = await supabase
      .from("loan_applications")
      .select("*")
      .eq("status", "approved");
    setApps(data ?? []);

    const { data: hist } = await supabase
      .from("valuation_history")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    setHistory(hist ?? []);

    const latest = (hist ?? []).find((r: any) => r.source === "scheduled");
    if (latest) {
      const sameRun = (hist ?? []).filter((r: any) => r.run_id === latest.run_id);
      const breaches = sameRun.filter(
        (r: any) =>
          (data ?? []).find((a: any) => a.id === r.application_id) &&
          Number(r.distress_value) <
            Number(
              (data ?? []).find((a: any) => a.id === r.application_id)
                ?.approved_amount ?? 0,
            ),
      ).length;
      setLatestRun({ at: latest.created_at, count: sameRun.length, breaches });
    } else {
      setLatestRun(null);
    }
  };

  useEffect(() => { load(); }, []);

  const triggerScheduledRun = async () => {
    setScheduling(true);
    const { data, error } = await supabase.functions.invoke("revalue-portfolio", {
      body: {},
    });
    setScheduling(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(
      `Scheduled job ran: ${data?.processed ?? 0} loans, ${data?.breaches ?? 0} breaches`,
    );
    load();
  };

  // Simulated batch re-evaluation: nudge market values ±5% with a fresh comp pull
  const reevaluate = async () => {
    setBusy(true);
    let touched = 0;
    for (const a of apps) {
      const { data: comps } = await supabase.from("comparables").select("*")
        .or(`pincode.eq.${a.property_pincode},city.eq.${a.property_city}`);
      // Apply a small market drift to simulate refreshed scrape
      const drift = 0.95 + Math.random() * 0.1;
      const driftedComps = (comps ?? []).map((c) => ({
        ...c, price: Number(c.price) * drift, price_per_sqft: Number(c.price_per_sqft) * drift,
      }));
      const v = runValuation({
        size_sqft: Number(a.property_size_sqft),
        age_years: Number(a.property_age_years),
        property_type: a.property_type,
        monthly_rental: Number(a.monthly_rental),
        comps: driftedComps as any,
      });
      await supabase.from("loan_applications").update({
        market_value: v.market_value,
        distress_value: v.distress_value,
        ltv_ratio: Number(((Number(a.approved_amount) / v.market_value) * 100).toFixed(2)),
      }).eq("id", a.id);
      touched++;
    }
    toast.success(`Re-evaluated ${touched} loans against latest comps`);
    setBusy(false);
    load();
  };

  const totalApproved = apps.reduce((s, a) => s + Number(a.approved_amount || 0), 0);
  const totalCollateral = apps.reduce((s, a) => s + Number(a.market_value || 0), 0);
  const coverageRatio = totalApproved > 0 ? (totalCollateral / totalApproved) : 0;
  const stressed = apps.filter((a) => Number(a.ltv_ratio) > 80).length;

  return (
    <AppShell>
      <div className="p-8 space-y-6">
        <header className="flex items-end justify-between gap-6 flex-wrap">
          <div>
            <p className="text-xs uppercase tracking-widest text-primary mb-2">Portfolio Monitoring</p>
            <h1 className="text-3xl font-semibold tracking-tight">Risk & ALM</h1>
            <p className="text-muted-foreground mt-1">
              Scheduled daily re-valuation runs at 02:00 UTC. Trigger ad-hoc runs for stress-tests below.
            </p>
          </div>
          <div className="flex gap-2">
            <Button onClick={triggerScheduledRun} disabled={scheduling} variant="default">
              <CalendarClock className={`h-4 w-4 mr-2 ${scheduling ? "animate-spin" : ""}`} />
              Run scheduled job now
            </Button>
            <Button onClick={reevaluate} disabled={busy} variant="secondary">
              <RefreshCw className={`h-4 w-4 mr-2 ${busy ? "animate-spin" : ""}`} />
              Quick stress drift
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Stat label="Loans live" value={String(apps.length)} />
          <Stat label="Outstanding (approved)" value={inr(totalApproved)} />
          <Stat label="Collateral coverage" value={`${(coverageRatio * 100).toFixed(0)}%`} />
          <Stat label="LTV > 80% (stress)" value={String(stressed)} accent={stressed > 0} />
        </div>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-primary" /> Last scheduled run
            </CardTitle>
            <CardDescription>
              Cron: <code className="text-foreground">0 2 * * *</code> UTC ·
              writes to <code className="text-foreground">valuation_history</code>
            </CardDescription>
          </CardHeader>
          <CardContent>
            {latestRun ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">Ran at</div>
                  <div className="mt-1 font-medium">
                    {new Date(latestRun.at).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">Loans processed</div>
                  <div className="mt-1 font-medium tabular-nums">{latestRun.count}</div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">Coverage breaches</div>
                  <div
                    className={`mt-1 font-medium tabular-nums flex items-center gap-1.5 ${
                      latestRun.breaches > 0 ? "text-destructive" : "text-success"
                    }`}
                  >
                    {latestRun.breaches > 0 && <TrendingDown className="h-4 w-4" />}
                    {latestRun.breaches}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-sm text-muted-foreground">
                No scheduled run recorded yet. Click <em>Run scheduled job now</em> to kick one off.
              </div>
            )}
          </CardContent>
        </Card>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2"><Activity className="h-4 w-4 text-primary" /> Live book</CardTitle>
            <CardDescription>Approved loans with current LTV vs collateral</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left p-4">Applicant</th>
                  <th className="text-left p-4">City</th>
                  <th className="text-left p-4">Approved</th>
                  <th className="text-left p-4">Collateral</th>
                  <th className="text-left p-4">LTV</th>
                </tr>
              </thead>
              <tbody>
                {apps.map((a) => (
                  <tr key={a.id} className="border-b border-border/50">
                    <td className="p-4">{a.applicant_name}</td>
                    <td className="p-4">{a.property_city}</td>
                    <td className="p-4">{inr(a.approved_amount)}</td>
                    <td className="p-4">{inr(a.market_value)}</td>
                    <td className={`p-4 ${Number(a.ltv_ratio) > 80 ? "text-destructive" : Number(a.ltv_ratio) > 65 ? "text-warning" : "text-success"}`}>{a.ltv_ratio}%</td>
                  </tr>
                ))}
                {apps.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">No approved loans yet.</td></tr>}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base">Recent valuation snapshots</CardTitle>
            <CardDescription>Latest 50 entries across all runs</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left p-4">When</th>
                  <th className="text-left p-4">Source</th>
                  <th className="text-left p-4">Application</th>
                  <th className="text-left p-4">Market</th>
                  <th className="text-left p-4">Distress</th>
                  <th className="text-left p-4">RPI</th>
                  <th className="text-left p-4">LTV</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-b border-border/40">
                    <td className="p-4 whitespace-nowrap text-muted-foreground">
                      {new Date(h.created_at).toLocaleString()}
                    </td>
                    <td className="p-4 font-mono text-xs text-primary">{h.source}</td>
                    <td className="p-4 font-mono text-xs">{h.application_id?.slice(0, 8)}</td>
                    <td className="p-4">{inr(Number(h.market_value))}</td>
                    <td className="p-4">{inr(Number(h.distress_value))}</td>
                    <td className="p-4 tabular-nums">{h.resale_potential_index}</td>
                    <td className="p-4 tabular-nums">{h.ltv_ratio ?? "—"}%</td>
                  </tr>
                ))}
                {history.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      No valuation history yet — run the scheduled job to populate.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <Card style={{ background: "var(--gradient-card)" }}>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-widest text-muted-foreground">{label}</div>
        <div className={`text-2xl font-semibold mt-1 tracking-tight ${accent ? "text-warning" : ""}`}>{value}</div>
      </CardContent>
    </Card>
  );
}