import { useEffect, useState } from "react";
import { AppShell } from "@/components/app/AppShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { inr } from "@/lib/engine/valuation";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, FileText, Gauge, ShieldCheck } from "lucide-react";

type App = { id: string; status: string; requested_amount: number; approved_amount: number | null; market_value: number | null; property_city: string; property_address: string; created_at: string; confidence_score: number | null };

export default function Dashboard() {
  const { primaryRole } = useAuth();
  const [apps, setApps] = useState<App[]>([]);

  useEffect(() => {
    supabase.from("loan_applications").select("*").order("created_at", { ascending: false }).limit(10)
      .then(({ data }) => setApps((data ?? []) as App[]));
  }, []);

  const totalRequested = apps.reduce((s, a) => s + Number(a.requested_amount || 0), 0);
  const totalApproved = apps.reduce((s, a) => s + Number(a.approved_amount || 0), 0);
  const totalCollateral = apps.reduce((s, a) => s + Number(a.market_value || 0), 0);
  const pending = apps.filter((a) => a.status === "submitted" || a.status === "under_review").length;

  return (
    <AppShell>
      <div className="p-8 space-y-8">
        <header className="flex items-end justify-between gap-6">
          <div>
            <p className="text-xs uppercase tracking-widest text-primary mb-2">{primaryRole} workspace</p>
            <h1 className="text-3xl font-semibold tracking-tight">Operations overview</h1>
            <p className="text-muted-foreground mt-1">End-to-end pipeline from origination to decisioning.</p>
          </div>
          <Link to="/apply" className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90">
            Start new application <ArrowRight className="h-4 w-4" />
          </Link>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Stat icon={FileText} label="Pending review" value={String(pending)} />
          <Stat icon={Building2} label="Requested" value={inr(totalRequested)} />
          <Stat icon={ShieldCheck} label="Approved" value={inr(totalApproved)} />
          <Stat icon={Gauge} label="Collateral value" value={inr(totalCollateral)} />
        </div>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader><CardTitle>Recent applications</CardTitle></CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left p-4">Property</th>
                  <th className="text-left p-4">Requested</th>
                  <th className="text-left p-4">Market value</th>
                  <th className="text-left p-4">Confidence</th>
                  <th className="text-left p-4">Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {apps.length === 0 && (
                  <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No applications yet. Start one above.</td></tr>
                )}
                {apps.map((a) => (
                  <tr key={a.id} className="border-b border-border/50 hover:bg-secondary/40">
                    <td className="p-4">
                      <div className="font-medium">{a.property_city}</div>
                      <div className="text-xs text-muted-foreground truncate max-w-[260px]">{a.property_address}</div>
                    </td>
                    <td className="p-4">{inr(a.requested_amount)}</td>
                    <td className="p-4">{a.market_value ? inr(a.market_value) : "—"}</td>
                    <td className="p-4">{a.confidence_score ? `${a.confidence_score}%` : "—"}</td>
                    <td className="p-4"><StatusBadge status={a.status} /></td>
                    <td className="p-4 text-right">
                      <Link to={`/applications/${a.id}`} className="text-primary text-xs hover:underline">Open →</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof FileText; label: string; value: string }) {
  return (
    <Card style={{ background: "var(--gradient-card)" }}>
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs uppercase tracking-widest text-muted-foreground">{label}</span>
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <div className="text-2xl font-semibold tracking-tight">{value}</div>
      </CardContent>
    </Card>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    submitted: "bg-secondary text-foreground",
    under_review: "bg-warning/20 text-warning border-warning/30",
    approved: "bg-success/20 text-success border-success/30",
    rejected: "bg-destructive/20 text-destructive border-destructive/30",
  };
  return <Badge variant="outline" className={`capitalize ${map[status] ?? ""}`}>{status.replace("_", " ")}</Badge>;
}