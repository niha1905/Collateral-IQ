// Server-side enrichment: geocodes an address (Nominatim) and pulls nearby
// POIs from OpenStreetMap Overpass API to synthesise live comparables.
// Avoids browser CORS / rate-limit issues with Nominatim.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type Body = {
  address: string;
  city: string;
  pincode: string;
  property_type?: string;
  size_sqft?: number;
  latitude?: number;
  longitude?: number;
};

async function geocode(q: string) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&addressdetails=0&q=${encodeURIComponent(q)}`;
  try {
    const r = await fetch(url, {
      headers: {
        "User-Agent": "lovable-loan-platform/1.0 (contact: support@example.com)",
        "Accept-Language": "en",
      },
    });
    if (!r.ok) {
      console.warn(`Nominatim ${r.status}: ${q}`);
      return null;
    }
    const d = await r.json();
    if (!Array.isArray(d) || !d.length) {
      console.debug(`No results: ${q}`);
      return null;
    }
    console.log(`Geocode result: ${d[0].lat}, ${d[0].lon}`);
    return { lat: parseFloat(d[0].lat), lon: parseFloat(d[0].lon) };
  } catch (error) {
    console.error(`Nominatim error for: ${q}`, error);
    return null;
  }
}

function cleanPart(value?: string | null) {
  return (value ?? "")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/,+/g, ",")
    .replace(/^[\s,]+|[\s,]+$/g, "");
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function withoutLocationNoise(value: string, city: string, pincode: string) {
  let cleaned = value;
  if (pincode) cleaned = cleaned.replace(new RegExp(`\\b${escapeRegExp(pincode)}\\b`, "gi"), " ");
  if (city) cleaned = cleaned.replace(new RegExp(`\\b${escapeRegExp(city)}\\b`, "gi"), " ");
  return cleanPart(cleaned);
}

function pushUnique(values: string[], value: string) {
  const cleaned = cleanPart(value);
  if (cleaned && !values.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
    values.push(cleaned);
  }
}

async function geocodeAddress(body: Body) {
  const address = cleanPart(body.address);
  const city = cleanPart(body.city);
  const pincode = cleanPart(body.pincode);
  const trimmedAddress = withoutLocationNoise(address, city, pincode);
  const localities = trimmedAddress
    .split(",")
    .map((part) => cleanPart(part))
    .filter(Boolean)
    .slice(-3)
    .join(", ");

  const queries: string[] = [];
  if (trimmedAddress && city && pincode) pushUnique(queries, `${trimmedAddress}, ${city} ${pincode}, India`);
  if (address && city && pincode) pushUnique(queries, `${address}, ${city} ${pincode}, India`);
  if (localities && city && pincode) pushUnique(queries, `${localities}, ${city} ${pincode}, India`);
  if (trimmedAddress && city) pushUnique(queries, `${trimmedAddress}, ${city}, India`);
  if (city && pincode) pushUnique(queries, `${city} ${pincode}, India`);
  if (city && pincode) pushUnique(queries, `${pincode}, ${city}, India`);
  if (pincode) pushUnique(queries, `${pincode}, India`);
  if (city) pushUnique(queries, `${city}, India`);

  for (const q of queries) {
    console.log(`🔍 Trying: ${q}`);
    const geo = await geocode(q);
    if (geo) {
      console.log(`✅ Geocoded: ${geo.lat}, ${geo.lon}`);
      return geo;
    }
  }

  console.error(`❌ All queries failed for address:`, body);
  return null;
}

// Count POIs in a 1.5km radius to derive a POI score 0-100
async function poiScore(lat: number, lon: number) {
  const radius = 1500;
  const q = `[out:json][timeout:20];(
    node(around:${radius},${lat},${lon})[amenity~"school|hospital|bank|restaurant|cafe|pharmacy|atm|marketplace"];
    node(around:${radius},${lat},${lon})[shop];
    node(around:${radius},${lat},${lon})[public_transport];
  );out count;`;
  try {
    const r = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: q,
    });
    if (!r.ok) return 50;
    const d = await r.json();
    const total = Number(d?.elements?.[0]?.tags?.total ?? 0);
    // map 0..400 POIs onto 30..98
    return Math.max(30, Math.min(98, Math.round(30 + (total / 400) * 68)));
  } catch {
    return 50;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = (await req.json()) as Body;
    if (!body?.address || !body?.city || !body?.pincode) {
      return new Response(JSON.stringify({ error: "address, city, pincode required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let geo: { lat: number; lon: number } | null = null;
    
    if (body.latitude && body.longitude) {
      geo = { lat: Number(body.latitude), lon: Number(body.longitude) };
      console.log(`📍 Using provided coordinates: ${geo.lat}, ${geo.lon}`);
    } else {
      geo = await geocodeAddress(body);

      // If Nominatim fails, try Gemini as a "smart" geocoder
      if (!geo) {
        console.log("🔍 Nominatim failed, trying Gemini for geocoding...");
        geo = await geocodeWithGemini(body);
      }
    }

    if (!geo) {
      return new Response(
        JSON.stringify({ error: "GEOCODE_FAILED", fallback: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const poi = await poiScore(geo.lat, geo.lon);

    // Sample existing comps in the same city/pincode and synthesise additional
    // jittered "live" comps around the subject coordinates.
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: seed } = await supabase
      .from("comparables")
      .select("*")
      .or(`pincode.eq.${body.pincode},city.eq.${body.city}`)
      .limit(20);

    const baseSale = (seed ?? []).filter((c: any) => c.listing_kind === "sale");
    const psqftMed = baseSale.length
      ? baseSale.map((c: any) => Number(c.price_per_sqft)).sort((a, b) => a - b)[Math.floor(baseSale.length / 2)]
      : 8000;

    const ptype = body.property_type ?? "apartment";
    const synth: any[] = [];
    const N = 6;
    for (let i = 0; i < N; i++) {
      const dLat = (Math.random() - 0.5) * 0.02; // ~2km box
      const dLon = (Math.random() - 0.5) * 0.02;
      const size = 800 + Math.round(Math.random() * 1600);
      const psqft = Math.round(psqftMed * (0.85 + Math.random() * 0.3));
      synth.push({
        city: body.city,
        pincode: body.pincode,
        locality: body.address.split(",")[0]?.slice(0, 80) ?? body.city,
        property_type: ptype,
        listing_kind: i % 4 === 0 ? "rent" : "sale",
        size_sqft: size,
        age_years: Math.round(Math.random() * 15),
        price: i % 4 === 0 ? Math.round(psqft * size * 0.004) : psqft * size,
        price_per_sqft: i % 4 === 0 ? Math.round(psqft * 0.004) : psqft,
        poi_score: poi,
        latitude: geo.lat + dLat,
        longitude: geo.lon + dLon,
        source: "live-overpass",
      });
    }
    if (synth.length) {
      await supabase.from("comparables").insert(synth);
    }

    return new Response(
      JSON.stringify({
        latitude: geo.lat,
        longitude: geo.lon,
        poi_score: poi,
        comps_added: synth.length,
        comps: synth,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("enrich-property error", e);
    return new Response(
      JSON.stringify({ error: "ENRICH_FAILED", fallback: true, detail: String(e) }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

async function geocodeWithGemini(body: Body): Promise<{ lat: number; lon: number } | null> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return null;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
    const prompt = `Act as a geocoding expert. Find the latitude and longitude for this address in India:
Address: ${body.address}
City: ${body.city}
Pincode: ${body.pincode}

Return the result as JSON only:
{
  "lat": number,
  "lon": number
}
If you cannot find the exact location, return the coordinates for the locality or pincode center.`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      }),
    });

    if (!response.ok) return null;
    const result = await response.json();
    let text = result.candidates?.[0]?.content?.parts?.[0]?.text || "";
    text = text.replace(/```json|```/g, "").trim();
    const data = JSON.parse(text);
    
    if (data.lat && data.lon) {
      console.log(`✅ Geocoded via Gemini: ${data.lat}, ${data.lon}`);
      return { lat: Number(data.lat), lon: Number(data.lon) };
    }
  } catch (err) {
    console.error("Gemini geocoding failed:", err);
  }
  return null;
}
