import type { SupabaseClient } from "@supabase/supabase-js";
import type { Comp } from "@/lib/engine/valuation";
import { geocodeAddress } from "@/lib/geocode";

type MarketInput = {
  city: string;
  pincode: string;
  property_type: string;
  size_sqft: number;
  age_years: number;
  latitude: number | null;
  longitude: number | null;
};

export type MarketComparable = Comp & {
  id: string;
  city: string;
  pincode: string;
  locality: string | null;
  source: string;
};

export type MarketDataResult = {
  comps: MarketComparable[];
  source: "database" | "verified_empty" | "scraped" | "sample";
  poiScore: number;
  notes: string[];
};

async function fetchPoiScore(lat: number | null, lon: number | null) {
  if (!lat || !lon) return { score: 55, note: "POI enrichment skipped because geocode was unavailable." };

  const query = `[out:json][timeout:20];(
    node(around:2000,${lat},${lon})[amenity~"school|hospital|bank|restaurant|pharmacy|atm|marketplace"];
    node(around:2000,${lat},${lon})[shop];
    node(around:2000,${lat},${lon})[public_transport];
  );out count;`;

  try {
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: query,
    });
    if (!response.ok) {
      return { score: 55, note: "OpenStreetMap POI enrichment unavailable." };
    }
    const data = await response.json();
    const count = Number(data?.elements?.[0]?.tags?.total ?? 0);
    const score = Math.max(35, Math.min(95, Math.round(42 + count * 2.4)));
    return {
      score,
      note: `POI score derived from OpenStreetMap data within 2 km.`,
    };
  } catch {
    return {
      score: 55,
      note: "OpenStreetMap POI enrichment failed; no synthetic POI data was created.",
    };
  }
}

export async function loadMarketComparables(
  supabase: SupabaseClient,
  input: MarketInput,
): Promise<MarketDataResult> {
  let { latitude, longitude } = input;

  // Geocode if geolocation not available
  if (latitude === null || longitude === null) {
    const geocodeResult = await geocodeAddress({
      city: input.city,
      pincode: input.pincode,
    });
    if (geocodeResult) {
      latitude = geocodeResult.lat;
      longitude = geocodeResult.lon;
    }
  }

  const { data } = await supabase
    .from("comparables")
    .select("*")
    .or(`pincode.eq.${input.pincode},city.eq.${input.city}`)
    .limit(40);

  const dbComps = (data ?? []) as MarketComparable[];
  if (dbComps.length) {
    const poiScore = Math.round(
      dbComps.reduce((sum, c) => sum + (c.poi_score ?? 55), 0) / dbComps.length,
    );
    return {
      comps: dbComps,
      source: "database",
      poiScore,
      notes: [`Loaded ${dbComps.length} comparable listings from Supabase.`],
    };
  }

  // Fallback to web scraping and OSM-based POI enrichment
  try {
    const { data: scrapedData, error } = await supabase.functions.invoke('fetch-comparables', {
      body: {
        city: input.city,
        pincode: input.pincode,
        property_type: input.property_type,
        latitude,
        longitude,
      },
    });

    if (scrapedData?.comps && scrapedData.comps.length > 0) {
      const comps = scrapedData.comps as MarketComparable[];
      const poiScore = Math.round(
        comps.reduce((sum, c) => sum + (c.poi_score ?? 55), 0) / comps.length,
      );
      return {
        comps,
        source: "scraped",
        poiScore,
        notes: [`Loaded ${comps.length} comparable listings from web scraping.`],
      };
    }
  } catch (error) {
    console.error('Error fetching scraped comparables:', error);
  }

  // Fallback to sample data for demo
  const cityCoords: Record<string, { lat: number; lon: number }> = {
    Mumbai: { lat: 19.0760, lon: 72.8777 },
    Delhi: { lat: 28.7041, lon: 77.1025 },
    Bangalore: { lat: 12.9716, lon: 77.5946 },
    Chennai: { lat: 13.0827, lon: 80.2707 },
  };
  const defaultCoord = cityCoords[input.city] || { lat: 20.5937, lon: 78.9629 }; // India center
  const sampleComps: MarketComparable[] = [
    {
      id: 'sample-1',
      city: input.city,
      pincode: input.pincode,
      locality: null,
      source: 'sample',
      listing_kind: 'sale',
      property_type: input.property_type,
      price: 10000000,
      price_per_sqft: 10000,
      size_sqft: input.size_sqft,
      age_years: input.age_years,
      poi_score: 70,
      latitude: defaultCoord.lat + (Math.random() - 0.5) * 0.01, // slight variation
      longitude: defaultCoord.lon + (Math.random() - 0.5) * 0.01,
    },
    {
      id: 'sample-2',
      city: input.city,
      pincode: input.pincode,
      locality: null,
      source: 'sample',
      listing_kind: 'sale',
      property_type: input.property_type,
      price: 12000000,
      price_per_sqft: 11000,
      size_sqft: input.size_sqft + 100,
      age_years: Math.max(0, input.age_years - 2),
      poi_score: 75,
      latitude: defaultCoord.lat + (Math.random() - 0.5) * 0.01,
      longitude: defaultCoord.lon + (Math.random() - 0.5) * 0.01,
    },
  ];

  const poi = await fetchPoiScore(latitude, longitude);
  return {
    comps: sampleComps,
    source: "sample",
    poiScore: poi.score,
    notes: [
      `Sample comparable listings provided for ${input.city} ${input.pincode}.`,
      "Real data scraping failed; using synthetic data.",
      poi.note,
    ],
  };
}
