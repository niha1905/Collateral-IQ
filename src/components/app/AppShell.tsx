import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth, type AppRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Building2, FileText, Gauge, LayoutDashboard, LogOut, ShieldCheck, Users } from "lucide-react";
import { ReactNode } from "react";

type NavItem = { to: string; label: string; icon: typeof Building2; roles: AppRole[] };

const NAV: NavItem[] = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard, roles: ["customer", "dsa", "underwriter", "admin"] },
  { to: "/apply", label: "New Application", icon: FileText, roles: ["customer", "dsa", "admin"] },
  { to: "/applications", label: "Applications", icon: Building2, roles: ["customer", "dsa", "underwriter", "admin"] },
  { to: "/portfolio", label: "Portfolio Risk", icon: Gauge, roles: ["underwriter", "admin"] },
  { to: "/admin", label: "Admin", icon: Users, roles: ["admin"] },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, primaryRole, hasAny } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();

  const items = NAV.filter((n) => hasAny(n.roles));

  const logout = async () => {
    await supabase.auth.signOut();
    nav("/auth");
  };

  return (
    <div className="min-h-screen flex">
      <aside className="w-64 border-r border-border bg-card/40 backdrop-blur flex flex-col">
        <div className="p-5 border-b border-border">
          <Link to="/dashboard" className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-md bg-primary grid place-items-center">
              <ShieldCheck className="h-4 w-4 text-primary-foreground" />
            </div>
            <div>
              <div className="font-semibold tracking-tight">Collateral IQ</div>
              <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Underwriting Platform</div>
            </div>
          </Link>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {items.map((it) => {
            const active = loc.pathname.startsWith(it.to);
            const Icon = it.icon;
            return (
              <Link
                key={it.to}
                to={it.to}
                className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
                  active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                {it.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-3 border-t border-border space-y-2">
          <div className="px-2 py-1.5">
            <div className="text-xs text-muted-foreground truncate">{user?.email}</div>
            <Badge variant="outline" className="mt-1 capitalize border-primary/40 text-primary">{primaryRole}</Badge>
          </div>
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={logout}>
            <LogOut className="h-4 w-4 mr-2" /> Sign out
          </Button>
        </div>
      </aside>
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}