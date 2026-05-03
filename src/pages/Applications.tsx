import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "@/components/app/AppShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { inr } from "@/lib/engine/valuation";
import { StatusBadge } from "./Dashboard";

export default function Applications() {
  const [apps, setApps] = useState<any[]>([]);
  useEffect(() => {
    supabase.from("loan_applications").select("*").order("created_at", { ascending: false })
      .then(({ data }) => setApps(data ?? []));
  }, []);

  return (
    <AppShell>
      <div className="p-8 space-y-6">
        <header>
          <p className="text-xs uppercase tracking-widest text-primary mb-2">Pipeline</p>
          <h1 className="text-3xl font-semibold tracking-tight">All applications</h1>
        </header>
        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader><CardTitle className="text-base">{apps.length} application(s)</CardTitle></CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left p-4">Applicant</th>
                  <th className="text-left p-4">Property</th>
                  <th className="text-left p-4">Requested</th>
                  <th className="text-left p-4">Approved</th>
                  <th className="text-left p-4">LTV</th>
                  <th className="text-left p-4">Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {apps.map((a) => (
                  <tr key={a.id} className="border-b border-border/50 hover:bg-secondary/40">
                    <td className="p-4">{a.applicant_name}</td>
                    <td className="p-4">
                      <div className="capitalize">{a.property_type} · {a.property_city}</div>
                      <div className="text-xs text-muted-foreground">{a.property_size_sqft} sqft</div>
                    </td>
                    <td className="p-4">{inr(a.requested_amount)}</td>
                    <td className="p-4">{a.approved_amount ? inr(a.approved_amount) : "—"}</td>
                    <td className="p-4">{a.ltv_ratio ? `${a.ltv_ratio}%` : "—"}</td>
                    <td className="p-4"><StatusBadge status={a.status} /></td>
                    <td className="p-4"><Link to={`/applications/${a.id}`} className="text-primary text-xs hover:underline">Review →</Link></td>
                  </tr>
                ))}
                {apps.length === 0 && (
                  <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No applications.</td></tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}