import type { Comp, ValuationResult } from "@/lib/engine/valuation";

type MlPredictionInput = {
  locality?: string | null;
  property_address?: string | null;
  property_type: string;
  property_size_sqft: number;
  property_age_years: number;
  latitude?: number | null;
  longitude?: number | null;
  comps: Comp[];
};

export type MlPrediction = {
  predicted_price: number;
  predicted_price_inr: number;
  price_range: [number, number];
  price_per_sqft: number;
  liquidity: string;
  liquidity_confidence: number;
  liquidity_proba: Record<string, number>;
  rpi: number;
  market_position: string;
  locality_avg_price: number;
  freshness_score: number;
  is_new_construction: boolean;
  model_version: string;
};

const ML_SERVICE_URL = import.meta.env.VITE_ML_SERVICE_URL ?? "http://127.0.0.1:8011";

function inferLocality(input: MlPredictionInput) {
  if (input.locality) return input.locality;
  const firstAddressPart = input.property_address?.split(",").map((part) => part.trim()).filter(Boolean).at(-1);
  const compLocality = input.comps.find((comp: any) => comp.locality)?.["locality"];
  return firstAddressPart || compLocality || "Unknown";
}

function inferBedrooms(sizeSqft: number) {
  if (sizeSqft >= 1900) return 4;
  if (sizeSqft >= 1200) return 3;
  if (sizeSqft >= 650) return 2;
  return 1;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medianPricePerSqft(comps: Comp[]) {
  return median(
    comps
      .filter((comp) => comp.listing_kind === "sale")
      .map((comp) => Number(comp.price_per_sqft))
      .filter((value) => Number.isFinite(value) && value > 0),
  );
}

export async function fetchMlPrediction(input: MlPredictionInput): Promise<MlPrediction | null> {
  try {
    const bedrooms = inferBedrooms(input.property_size_sqft);
    const response = await fetch(`${ML_SERVICE_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locality: inferLocality(input),
        builder: "Unknown",
        property_status: input.property_age_years <= 1 ? "Under Construction" : "Ready to move",
        property_type: input.property_type,
        area_sqft: input.property_size_sqft,
        bedrooms,
        bathrooms: Math.max(1, Math.min(5, bedrooms)),
        age_years: input.property_age_years,
        price_per_sqft: medianPricePerSqft(input.comps),
        lat: input.latitude,
        lng: input.longitude,
      }),
    });

    if (!response.ok) {
      console.warn(`ML prediction service returned ${response.status}`);
      return null;
    }

    return (await response.json()) as MlPrediction;
  } catch (error) {
    console.warn("ML prediction unavailable; using deterministic valuation", error);
    return null;
  }
}

export function mergeMlValuation(base: ValuationResult, prediction: MlPrediction | null): ValuationResult {
  if (!prediction?.predicted_price_inr) return base;

  const marketValue = Math.round(prediction.predicted_price_inr);
  const distressDiscount = base.distress_value && base.market_value
    ? 1 - base.distress_value / base.market_value
    : 0.22;

  return {
    ...base,
    market_value: marketValue,
    circle_rate_per_sqft: Math.round(prediction.price_per_sqft * 0.85),
    distress_value: Math.round(marketValue * (1 - distressDiscount)),
    resale_potential_index: Math.round(prediction.rpi),
    confidence_score: Math.max(base.confidence_score, Math.round(prediction.liquidity_confidence * 100)),
    notes: [
      `ML valuation model predicted ${prediction.predicted_price.toFixed(2)} lakh with ${prediction.liquidity} liquidity.`,
      `Model market position: ${prediction.market_position}.`,
      ...base.notes,
    ],
  };
}
