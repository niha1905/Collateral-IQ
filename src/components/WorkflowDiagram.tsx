import { ArrowRight, Building2, MapPin, Gauge, ShieldCheck, Activity, BarChart3 } from "lucide-react";

export const WorkflowDiagram = () => {
  const steps = [
    {
      title: "1 · Application Login",
      body: "Customer submits property metadata and basic loan requirements through the front-end.",
      icon: Building2,
      cards: ["Property Inputs", "Initial Validation"],
    },
    {
      title: "2 · Real-Time Enrichment",
      body: "Engine normalizes address, geocodes, and pulls nearby POI and listing comparables.",
      icon: MapPin,
      cards: ["Data Sources", "POI Proximity"],
    },
    {
      title: "3 · Valuation & Liquidity",
      body: "Calculates market/distress ranges and Resale Potential Index (RPI).",
      icon: Gauge,
      cards: ["Market Value", "Liquidity Score"],
    },
    {
      title: "4 · Risk Review",
      body: "Underwriter dashboard surfaces risk flags, drivers, and comparable audit trails.",
      icon: ShieldCheck,
      cards: ["Decision Hub", "Governance Log"],
    },
    {
      title: "5 · Decision & Offer",
      body: "Credit rules apply LTV and pricing adjustments to generate a loan offer.",
      icon: BarChart3,
      cards: ["Policy Engine", "Offer Generation"],
    },
    {
      title: "6 · Portfolio Monitoring",
      body: "Batch re-valuation tracks market risk and collateral coverage in real-time.",
      icon: Activity,
      cards: ["Batch Re-mark", "ALM Insights"],
    },
  ];

  return (
    <div className="py-16">
      <div className="text-center mb-12">
        <h2 className="text-3xl font-semibold tracking-tight">End-to-End Collateral Workflow</h2>
        <p className="text-muted-foreground mt-2 max-w-2xl mx-auto">
          A seamless flow from borrower submission to ongoing portfolio monitoring.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {steps.map((step, idx) => (
          <div key={idx} className="diagram-panel group">
            <div className="flex items-center gap-3 mb-4">
              <div className="h-10 w-10 rounded-lg bg-primary/10 border border-primary/20 grid place-items-center text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-all duration-300">
                <step.icon className="h-5 w-5" />
              </div>
              <h3 className="font-semibold tracking-tight text-sm text-primary uppercase tracking-[0.1em]">{step.title}</h3>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed mb-4">{step.body}</p>
            <div className="space-y-2">
              {step.cards.map((card, cidx) => (
                <div key={cidx} className="p-3 rounded-lg border border-border/40 bg-secondary/30 text-xs font-medium">
                  <div className="text-primary-foreground/70 uppercase tracking-tighter text-[10px] mb-1">Feature</div>
                  {card}
                </div>
              ))}
            </div>
            {idx < steps.length - 1 && (
              <div className="hidden lg:block absolute -right-3 top-1/2 -translate-y-1/2 z-10 text-muted-foreground/30">
                {/* Arrow hint removed for grid spacing, but visually implied by sequence */}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
