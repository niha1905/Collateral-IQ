import { useEffect, useState } from "react";
import { AppShell } from "@/components/app/AppShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Row = { id: string; full_name: string | null; roles: string[]; user_id: string };

export default function Admin() {
  const [rows, setRows] = useState<Row[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("dsa");

  const load = async () => {
    const { data: profiles } = await supabase.from("profiles").select("*");
    const { data: roles } = await supabase.from("user_roles").select("*");
    const merged = (profiles ?? []).map((p) => ({
      id: p.id,
      user_id: p.id,
      full_name: p.full_name,
      roles: (roles ?? []).filter((r) => r.user_id === p.id).map((r) => r.role),
    }));
    setRows(merged);
  };
  useEffect(() => { load(); }, []);

  const grantByName = async (userId: string, role: string) => {
    const { error } = await supabase.from("user_roles").insert({ user_id: userId, role: role as any });
    if (error) toast.error(error.message); else { toast.success(`Granted ${role}`); load(); }
  };
  const revoke = async (userId: string, role: string) => {
    const { error } = await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", role as any);
    if (error) toast.error(error.message); else { toast.success(`Revoked ${role}`); load(); }
  };

  return (
    <AppShell>
      <div className="p-8 space-y-6">
        <header>
          <p className="text-xs uppercase tracking-widest text-primary mb-2">Administration</p>
          <h1 className="text-3xl font-semibold tracking-tight">Users & roles</h1>
          <p className="text-muted-foreground mt-1">Promote users to DSA, Underwriter, or Admin.</p>
        </header>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base">All users</CardTitle>
            <CardDescription>Roles can be granted or revoked per user.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-muted-foreground border-b border-border">
                <tr><th className="text-left p-4">User</th><th className="text-left p-4">Roles</th><th className="text-left p-4">Grant</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-border/50">
                    <td className="p-4">
                      <div className="font-medium">{r.full_name ?? "—"}</div>
                      <div className="text-xs text-muted-foreground font-mono">{r.user_id.slice(0, 8)}…</div>
                    </td>
                    <td className="p-4 space-x-1">
                      {r.roles.map((rl) => (
                        <Badge key={rl} variant="outline" className="capitalize border-primary/40 text-primary cursor-pointer" onClick={() => revoke(r.user_id, rl)} title="Click to revoke">
                          {rl} ✕
                        </Badge>
                      ))}
                      {r.roles.length === 0 && <span className="text-xs text-muted-foreground">none</span>}
                    </td>
                    <td className="p-4">
                      <div className="flex gap-2">
                        <Select defaultValue="dsa" onValueChange={(v) => grantByName(r.user_id, v)}>
                          <SelectTrigger className="w-40 h-8 text-xs"><SelectValue placeholder="Grant role" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="dsa">DSA</SelectItem>
                            <SelectItem value="underwriter">Underwriter</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card style={{ background: "var(--gradient-card)" }}>
          <CardHeader>
            <CardTitle className="text-base">Bootstrap your own admin role</CardTitle>
            <CardDescription>The first signed-in user has no admin role. Use this one-time helper to make the currently signed-in user an admin.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="secondary" onClick={async () => {
              const { data, error } = await supabase.rpc("claim_admin_if_first");
              if (error) toast.error(error.message);
              else if (data) { toast.success("You are now admin — refresh to see Admin nav"); load(); }
              else toast.error("An admin already exists. Ask them to grant you the role.");
            }}>Make me admin (first user only)</Button>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}