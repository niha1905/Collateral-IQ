import { Link } from "react-router-dom";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ArrowRight, Building2, Gauge, MapPin, ShieldCheck } from "lucide-react";

import { WorkflowDiagram } from "@/components/WorkflowDiagram";

const Index = () => {
  const nav = useNavigate();
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) nav("/dashboard");
    });
  }, [nav]);

  return (
    <div className="min-h-screen bg-[#020617] text-slate-50 selection:bg-primary/30">
      <header className="px-8 py-5 flex items-center justify-between border-b border-white/5 bg-slate-950/50 backdrop-blur-xl sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-primary grid place-items-center shadow-lg shadow-primary/20">
            <ShieldCheck className="h-5 w-5 text-primary-foreground" />
          </div>
          <div>
            <span className="font-bold tracking-tight text-lg">Collateral IQ</span>
            <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-medium -mt-1">Prop-Tech AI</div>
          </div>
        </div>
        <Link to="/auth"><Button variant="secondary" size="sm" className="bg-white/5 hover:bg-white/10 border-white/10">Sign in</Button></Link>
      </header>

      <main className="px-8 pt-20 pb-32 max-w-7xl mx-auto relative">
        {/* Abstract background glow */}
        <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-primary/5 rounded-full blur-[120px] -z-10" />
        <div className="absolute top-40 right-1/4 w-[400px] h-[400px] bg-blue-500/5 rounded-full blur-[100px] -z-10" />

        <div className="flex flex-col items-start">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-[11px] font-semibold uppercase tracking-widest mb-8">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            NBFC Secured Lending · Hackathon Submission
          </div>
          
          <h1 className="text-6xl md:text-7xl font-bold tracking-tight max-w-4xl leading-[1.05] bg-gradient-to-br from-white via-white to-white/40 bg-clip-text text-transparent">
            AI-Powered Collateral Valuation & <br />
            <span className="text-primary">Resale Liquidity Engine.</span>
          </h1>
          
          <div className="text-2xl text-slate-400 mt-8 font-medium tracking-tight">
            A <span className="text-primary/80">“Bloomberg Terminal”</span> for Real Estate Collateral.
          </div>
          
          <p className="text-lg text-slate-500 mt-6 max-w-2xl leading-relaxed">
            Data-led valuation, liquidity, and risk intelligence for property-backed lending. 
            Origination, geo-enriched valuation, underwriter decisioning, and portfolio monitoring — in one workflow.
          </p>

          <div className="mt-10 flex items-center gap-6">
            <Link to="/auth">
              <Button size="xl" className="h-14 px-8 text-lg font-semibold shadow-xl shadow-primary/20">
                Get started <ArrowRight className="h-5 w-5 ml-2" />
              </Button>
            </Link>
            <div className="text-sm text-slate-500">
              <div className="font-semibold text-slate-300">Team SRMIST</div>
              Nihaarika S · Pearl Rubyth Thomas · Sai Krisha D
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-5 mt-32">
          <Feature icon={Building2} title="Origination" body="Capture property, KYC and loan ask in one unified form." />
          <Feature icon={MapPin} title="Enrichment" body="Geocode + nearby comps + POI density in real-time." />
          <Feature icon={Gauge} title="Valuation engine" body="Market & distress value ranges with P10/P90 confidence." />
          <Feature icon={ShieldCheck} title="Decisioning" body="Rule-based LTV pricing, EMI calculation & audit logs." />
        </div>

        <div className="mt-40 border-t border-white/5 pt-20">
          <WorkflowDiagram />
        </div>
      </main>

      <footer className="px-8 py-12 border-t border-white/5 bg-slate-950/20 text-center">
        <div className="text-slate-500 text-sm">
          AI-Powered Collateral Valuation & Resale Liquidity Engine · Team SRMIST
        </div>
      </footer>
    </div>
  );
};

function Feature({ icon: Icon, title, body }: { icon: any; title: string; body: string }) {
  return (
    <div className="p-6 rounded-2xl border border-white/5 bg-white/[0.02] backdrop-blur-sm hover:bg-white/[0.04] hover:border-white/10 transition-all duration-300 group">
      <div className="h-12 w-12 rounded-xl bg-slate-900 border border-white/10 grid place-items-center mb-5 group-hover:scale-110 transition-transform">
        <Icon className="h-6 w-6 text-primary" />
      </div>
      <div className="font-bold tracking-tight text-slate-100">{title}</div>
      <div className="text-sm text-slate-500 mt-2 leading-relaxed">{body}</div>
    </div>
  );
}

export default Index;
