// Deterministic valuation + decision engine.
// Inputs are property attributes + comparables list pulled from DB.

export type Comp = {
  listing_kind: string;
  property_type: string;
  price: number;
  price_per_sqft: number | null;
  size_sqft: number;
  age_years: number | null;
  poi_score: number | null;
  latitude: number | null;
  longitude: number | null;
};

export type ValuationInput = {
  size_sqft: number;
  age_years: number;
  property_type: string;
  monthly_rental?: number;
  comps: Comp[];
};

export type KeyDriver = {
  label: string;
  impact: "positive" | "negative";
  detail: string;
};

export type ValuationResult = {
  circle_rate_per_sqft: number;
  market_value: number;
  market_value_range: [number, number];
  distress_value: number;
  distress_value_range: [number, number];
  resale_potential_index: number;
  time_to_liquidate_days: number;
  time_to_sell_range: [number, number];
  confidence_score: number;
  comp_count: number;
  notes: string[];
  risk_flags: string[];
  key_drivers: KeyDriver[];
};

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function runValuation(input: ValuationInput): ValuationResult {
  const notes: string[] = [];
  const risk_flags: string[] = [];
  const key_drivers: KeyDriver[] = [];
  
  const sale = input.comps.filter((c) => c.listing_kind === "sale" && c.price_per_sqft);
  const rent = input.comps.filter((c) => c.listing_kind === "rent" && c.price_per_sqft);

  // Same property type weighted higher; fallback to all if too few
  const sameType = sale.filter((c) => c.property_type === input.property_type);
  const saleSet = sameType.length >= 3 ? sameType : sale;

  const psqft = median(saleSet.map((c) => Number(c.price_per_sqft)));
  const circle_rate_per_sqft = Math.round(psqft * 0.85); // govt circle rate typically below market

  // FRAUD CHECK: Size sanity check
  if (saleSet.length >= 5) {
    const avgSize = saleSet.reduce((s, c) => s + c.size_sqft, 0) / saleSet.length;
    if (input.size_sqft > avgSize * 2.5 || input.size_sqft < avgSize * 0.3) {
      risk_flags.push("SIZE_OUTLIER");
      notes.push(`Declared size (${input.size_sqft} sqft) is an outlier for this locality (avg ${Math.round(avgSize)} sqft).`);
    }
  }

  // Age depreciation: 0.6% per year, capped 25%
  const ageFactor = Math.max(0.75, 1 - Math.min(0.25, input.age_years * 0.006));
  if (input.age_years <= 3) {
    key_drivers.push({ label: "New Construction", impact: "positive", detail: "Property is less than 3 years old." });
  } else if (input.age_years > 15) {
    key_drivers.push({ label: "Aging Asset", impact: "negative", detail: `Property is ${input.age_years} years old; depreciation applied.` });
  }

  // POI uplift
  const avgPoi = saleSet.length
    ? saleSet.reduce((s, c) => s + (c.poi_score ?? 50), 0) / saleSet.length
    : 50;
  const poiFactor = 0.9 + (avgPoi / 100) * 0.2; // 0.9..1.1
  if (avgPoi > 75) {
    key_drivers.push({ label: "High Infra Access", impact: "positive", detail: "Excellent proximity to transit, schools, and hospitals." });
  } else if (avgPoi < 40) {
    key_drivers.push({ label: "Developing Zone", impact: "negative", detail: "Limited infrastructure and public services in immediate vicinity." });
  }

  const baseMarket = psqft * input.size_sqft * ageFactor * poiFactor;

  // Rental yield cross-check (cap-rate approach)
  let rentalCheck = 0;
  if (input.monthly_rental && input.monthly_rental > 0) {
    rentalCheck = (input.monthly_rental * 12) / 0.035; // 3.5% gross yield assumption
    const yield_pct = (input.monthly_rental * 12 / baseMarket) * 100;
    if (yield_pct > 6) {
      risk_flags.push("OVER_OPTIMISTIC_YIELD");
      notes.push(`Rental yield (${yield_pct.toFixed(1)}%) is significantly above market norms.`);
    }
    key_drivers.push({ label: "Income Producing", impact: "positive", detail: `Monthly rental of ${inr(input.monthly_rental)} supports valuation.` });
  } else if (rent.length) {
    const psqftRent = median(rent.map((c) => Number(c.price_per_sqft)));
    const estRent = psqftRent * input.size_sqft;
    rentalCheck = (estRent * 12) / 0.035;
  }

  const market_value = rentalCheck > 0
    ? Math.round(baseMarket * 0.7 + rentalCheck * 0.3)
    : Math.round(baseMarket);

  const market_value_range: [number, number] = [Math.round(market_value * 0.9), Math.round(market_value * 1.1)];

  // Distress: 22% haircut for residential, 30% for commercial/plot
  const distressDiscount = ["commercial", "plot"].includes(input.property_type) ? 0.30 : 0.22;
  const distress_value = Math.round(market_value * (1 - distressDiscount));
  const distress_value_range: [number, number] = [Math.round(distress_value * 0.9), Math.round(distress_value * 1.1)];

  // RPI: blend of POI, age (newer better), comp density
  const ageScore = Math.max(0, 100 - input.age_years * 2.5);
  const densityScore = Math.min(100, saleSet.length * 12);
  const resale_potential_index = Math.round(avgPoi * 0.5 + ageScore * 0.3 + densityScore * 0.2);

  // Time to liquidate inversely tied to RPI
  const time_to_liquidate_days = Math.round(180 - resale_potential_index * 1.2);
  const time_to_sell_range: [number, number] = [Math.round(time_to_liquidate_days * 0.8), Math.round(time_to_liquidate_days * 1.2)];

  // Confidence
  const confidence_score = Math.min(
    98,
    Math.round(40 + saleSet.length * 5 + (rent.length ? 10 : 0))
  );

  if (saleSet.length < 3) {
    notes.push("Low comparable density — value may be approximate.");
    risk_flags.push("LOW_COMP_DENSITY");
  }
  if (input.age_years > 25) notes.push("Property age >25y; depreciation cap applied.");
  if (rentalCheck === 0) notes.push("No rental data; pure capital-comparables approach used.");

  // Locality-property mismatch
  if (input.property_type === "plot" && avgPoi > 85) {
    risk_flags.push("TYPE_MISMATCH");
    notes.push("Standalone plot in highly developed/dense area is atypical.");
  }

  return {
    circle_rate_per_sqft,
    market_value,
    market_value_range,
    distress_value,
    distress_value_range,
    resale_potential_index,
    time_to_liquidate_days,
    time_to_sell_range,
    confidence_score,
    comp_count: saleSet.length,
    notes,
    risk_flags,
    key_drivers: key_drivers.slice(0, 3),
  };
}

// Decision engine — LTV banded by property type & confidence
export type DecisionInput = {
  market_value: number;
  requested_amount: number;
  monthly_income: number;
  tenure_months: number;
  property_type: string;
  confidence_score: number;
  legal_risk_flag: boolean;
};

export type DecisionResult = {
  approved_amount: number;
  interest_rate: number;
  emi: number;
  ltv_ratio: number;
  status: "approved" | "rejected";
  reason: string;
  rationale: string;
  factors: { label: string; value: string }[];
};

export function runDecision(d: DecisionInput): DecisionResult {
  const baseLtv = d.property_type === "commercial" ? 0.55 : d.property_type === "plot" ? 0.5 : 0.75;
  const ltvCap = d.confidence_score < 60 ? baseLtv - 0.1 : baseLtv;
  const maxByCollateral = Math.floor(d.market_value * ltvCap);

  // FOIR: EMI shouldn't exceed 50% of income
  const baseRate = 0.0875; // 8.75%
  const r = baseRate / 12;
  const n = d.tenure_months;
  // EMI for max-by-collateral
  const emiCalc = (P: number) => Math.round((P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1));

  const maxByIncome = (() => {
    const maxEmi = d.monthly_income * 0.5;
    const P = (maxEmi * (Math.pow(1 + r, n) - 1)) / (r * Math.pow(1 + r, n));
    return Math.floor(P);
  })();

  const eligible = Math.min(d.requested_amount, maxByCollateral, maxByIncome);

  const factors = [
    { label: "Market value", value: inr(d.market_value) },
    { label: "Requested amount", value: inr(d.requested_amount) },
    { label: "Base LTV cap", value: `${(baseLtv * 100).toFixed(0)}% (${d.property_type})` },
    { label: "Confidence-adjusted LTV", value: `${(ltvCap * 100).toFixed(0)}%` },
    { label: "Max by collateral", value: inr(maxByCollateral) },
    { label: "Max by income (FOIR 50%)", value: inr(maxByIncome) },
    { label: "Eligible amount", value: inr(eligible) },
    { label: "Confidence score", value: `${d.confidence_score}` },
    { label: "Legal risk", value: d.legal_risk_flag ? "FLAGGED" : "clear" },
  ];

  if (d.legal_risk_flag) {
    return {
      approved_amount: 0, interest_rate: 0, emi: 0,
      ltv_ratio: d.requested_amount / d.market_value,
      status: "rejected", reason: "Legal risk flagged by underwriter.",
      rationale:
        `REJECTED — legal risk flag is set by the underwriter, which overrides all credit checks. ` +
        `Requested ${inr(d.requested_amount)} against collateral worth ${inr(d.market_value)}. ` +
        `Resolve the legal issue, then re-run the decision.`,
      factors,
    };
  }
  if (eligible < 100000) {
    const reason = eligible === maxByIncome
      ? "Income insufficient for requested EMI."
      : "Collateral value insufficient for requested loan.";
    return {
      approved_amount: 0, interest_rate: 0, emi: 0,
      ltv_ratio: d.requested_amount / d.market_value,
      status: "rejected",
      reason,
      rationale:
        `REJECTED — ${reason} ` +
        `Eligibility resolves to ${inr(eligible)} (collateral cap ${inr(maxByCollateral)}, ` +
        `income cap ${inr(maxByIncome)} at FOIR 50%), below the ${inr(100000)} minimum ticket.`,
      factors,
    };
  }

  // Risk-based pricing: low confidence or high LTV → +rate
  const ltv = eligible / d.market_value;
  let rate = baseRate;
  if (ltv > 0.7) rate += 0.005;
  if (d.confidence_score < 70) rate += 0.0075;
  if (d.property_type === "commercial" || d.property_type === "plot") rate += 0.005;

  const r2 = rate / 12;
  const emi = Math.round((eligible * r2 * Math.pow(1 + r2, n)) / (Math.pow(1 + r2, n) - 1));

  const ratePartsParts: string[] = [`base ${(baseRate * 100).toFixed(2)}%`];
  if (ltv > 0.7) ratePartsParts.push("+0.50% (LTV>70%)");
  if (d.confidence_score < 70) ratePartsParts.push("+0.75% (confidence<70)");
  if (d.property_type === "commercial" || d.property_type === "plot")
    ratePartsParts.push(`+0.50% (${d.property_type})`);

  const reason = eligible < d.requested_amount
    ? "Approved at reduced amount based on collateral & income."
    : "Fully approved.";

  return {
    approved_amount: eligible,
    interest_rate: Number((rate * 100).toFixed(2)),
    emi,
    ltv_ratio: Number((ltv * 100).toFixed(2)),
    status: "approved",
    reason,
    rationale:
      `APPROVED — ${reason} ` +
      `Sanctioned ${inr(eligible)} of the ${inr(d.requested_amount)} requested at ` +
      `${(rate * 100).toFixed(2)}% (${ratePartsParts.join(", ")}), EMI ${inr(emi)} over ${n} months. ` +
      `Final LTV ${(ltv * 100).toFixed(1)}% against ${inr(d.market_value)} collateral; ` +
      `borrower's income cap allowed up to ${inr(maxByIncome)}.`,
    factors,
  };
}

export const inr = (n: number) => {
  if (!n && n !== 0) return "—";
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
};