// Scheduled re-valuation of the loan portfolio.
// Recomputes valuation for every application with status approved/under_review/submitted,
// writes a snapshot to valuation_history, and refreshes the live row on loan_applications.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type Comp = {
  listing_kind: string;
  property_type: string;
  price: number;
  price_per_sqft: number | null;
  size_sqft: number;
  age_years: number | null;
  poi_score: number | null;
};

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function runValuation(input: {
  size_sqft: number;
  age_years: number;
  property_type: string;
  monthly_rental?: number;
  comps: Comp[];
  shockPct?: number; // optional market shock e.g. -0.1 for -10%
}) {
  const sale = input.comps.filter(
    (c) => c.listing_kind === "sale" && c.price_per_sqft,
  );
  const rent = input.comps.filter(
    (c) => c.listing_kind === "rent" && c.price_per_sqft,
  );
  const sameType = sale.filter((c) => c.property_type === input.property_type);
  const saleSet = sameType.length >= 3 ? sameType : sale;

  const psqft = median(saleSet.map((c) => Number(c.price_per_sqft)));
  const ageFactor = Math.max(
    0.75,
    1 - Math.min(0.25, input.age_years * 0.006),
  );
  const avgPoi = saleSet.length
    ? saleSet.reduce((s, c) => s + (c.poi_score ?? 50), 0) / saleSet.length
    : 50;
  const poiFactor = 0.9 + (avgPoi / 100) * 0.2;
  const baseMarket = psqft * input.size_sqft * ageFactor * poiFactor;

  let rentalCheck = 0;
  if (input.monthly_rental && input.monthly_rental > 0) {
    rentalCheck = (input.monthly_rental * 12) / 0.035;
  } else if (rent.length) {
    const psqftRent = median(rent.map((c) => Number(c.price_per_sqft)));
    const estRent = psqftRent * input.size_sqft;
    rentalCheck = (estRent * 12) / 0.035;
  }

  let market_value =
    rentalCheck > 0
      ? Math.round(baseMarket * 0.7 + rentalCheck * 0.3)
      : Math.round(baseMarket);

  if (input.shockPct) {
    market_value = Math.round(market_value * (1 + input.shockPct));
  }

  const distressDiscount = ["commercial", "plot"].includes(input.property_type)
    ? 0.30
    : 0.22;
  const distress_value = Math.round(market_value * (1 - distressDiscount));

  const ageScore = Math.max(0, 100 - input.age_years * 2.5);
  const densityScore = Math.min(100, saleSet.length * 12);
  const resale_potential_index = Math.round(
    avgPoi * 0.5 + ageScore * 0.3 + densityScore * 0.2,
  );
  const time_to_liquidate_days = Math.round(180 - resale_potential_index * 1.2);
  const confidence_score = Math.min(
    98,
    Math.round(40 + saleSet.length * 5 + (rent.length ? 10 : 0)),
  );

  return {
    market_value,
    distress_value,
    resale_potential_index,
    time_to_liquidate_days,
    confidence_score,
    comp_count: saleSet.length,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
    });

    let shockPct = 0;
    if (req.method === "POST") {
      try {
        const body = await req.json();
        if (typeof body.shockPct === "number") shockPct = body.shockPct;
      } catch {
        /* ignore empty body */
      }
    }

    const runId = crypto.randomUUID();
    const startedAt = Date.now();

    const { data: apps, error: appErr } = await supabase
      .from("loan_applications")
      .select(
        "id, property_city, property_pincode, property_type, property_size_sqft, property_age_years, monthly_rental, requested_amount, market_value, status",
      )
      .in("status", ["approved", "under_review", "submitted"]);

    if (appErr) throw appErr;

    let processed = 0;
    let breaches = 0;
    const historyRows: Record<string, unknown>[] = [];

    for (const app of apps ?? []) {
      const { data: comps } = await supabase
        .from("comparables")
        .select("*")
        .or(
          `pincode.eq.${app.property_pincode},city.eq.${app.property_city}`,
        );

      const v = runValuation({
        size_sqft: Number(app.property_size_sqft),
        age_years: Number(app.property_age_years),
        property_type: app.property_type,
        monthly_rental: Number(app.monthly_rental ?? 0),
        comps: (comps ?? []) as Comp[],
        shockPct,
      });

      const ltv_ratio = v.market_value
        ? Number(((Number(app.requested_amount) / v.market_value) * 100).toFixed(2))
        : null;

      historyRows.push({
        application_id: app.id,
        run_id: runId,
        source: shockPct ? "stress_test" : "scheduled",
        market_value: v.market_value,
        distress_value: v.distress_value,
        resale_potential_index: v.resale_potential_index,
        time_to_liquidate_days: v.time_to_liquidate_days,
        confidence_score: v.confidence_score,
        comp_count: v.comp_count,
        ltv_ratio,
        notes: shockPct ? `Market shock ${(shockPct * 100).toFixed(0)}%` : null,
      });

      // Only refresh the live application row when this isn't a stress simulation
      if (!shockPct) {
        const { error: upErr } = await supabase
          .from("loan_applications")
          .update({
            market_value: v.market_value,
            distress_value: v.distress_value,
            resale_potential_index: v.resale_potential_index,
            time_to_liquidate_days: v.time_to_liquidate_days,
            confidence_score: v.confidence_score,
            comp_count: v.comp_count,
          })
          .eq("id", app.id);
        if (upErr) console.error("update failed", app.id, upErr.message);
      }

      // Coverage breach: distress value below requested loan
      if (v.distress_value < Number(app.requested_amount)) breaches++;
      processed++;
    }

    if (historyRows.length) {
      const { error: histErr } = await supabase
        .from("valuation_history")
        .insert(historyRows);
      if (histErr) console.error("history insert failed", histErr.message);
    }

    const summary = {
      run_id: runId,
      processed,
      breaches,
      shockPct,
      duration_ms: Date.now() - startedAt,
    };

    console.log("revalue-portfolio summary", JSON.stringify(summary));

    return new Response(JSON.stringify(summary), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown";
    console.error("revalue-portfolio error", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});