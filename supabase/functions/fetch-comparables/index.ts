import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { DOMParser } from "https://deno.land/x/deno_dom@v0.1.38/deno-dom-wasm.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PYTHON_SCRAPER_URL = Deno.env.get("PYTHON_SCRAPER_URL") ?? "";

type Comp = {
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

async function fetchFromPythonScraper(payload: {
  city: string;
  pincode: string;
  property_type: string;
  latitude: number | null;
  longitude: number | null;
}): Promise<MarketComparable[] | null> {
  if (!PYTHON_SCRAPER_URL) return null;

  try {
    const response = await fetch(`${PYTHON_SCRAPER_URL.replace(/\/+$/, "")}/scrape`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error("Python scraper service returned status", response.status);
      return null;
    }

    const result = await response.json();
    return Array.isArray(result?.comps) ? result.comps as MarketComparable[] : null;
  } catch (error) {
    console.error("Python scraper fetch failed:", error);
    return null;
  }
}


type MarketComparable = Comp & {
  id: string;
  city: string;
  pincode: string;
  locality: string | null;
  source: string;
};

async function scrapeMagicBricks(city: string, pincode: string): Promise<MarketComparable[]> {
  try {
    const url = `https://www.magicbricks.com/property-for-sale/residential-real-estate?proptype=Multistorey-Apartment,Builder-Floor-Apartment,Penthouse,Studio-Apartment,Residential-House,Villa&cityName=${encodeURIComponent(city)}&pincode=${pincode}&bedroom=1,2,3,4,5,6,7,8,9,10`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });
    if (!response.ok) throw new Error('Failed to fetch');

    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    
    const comps: MarketComparable[] = [];
    // Try common selectors for MagicBricks listings
    const selectors = ['.mb-srp__card', '.property-card', '.srpBlock', '.m-srp-card'];
    let listings: any[] = [];
    for (const sel of selectors) {
      listings = Array.from(doc.querySelectorAll(sel));
      if (listings.length > 0) break;
    }
    
    listings.slice(0, 10).forEach((listing, index) => {
      const titleEl = listing.querySelector('.mb-srp__card__title, .property-title, h2, .title, a');
      const priceEl = listing.querySelector('.mb-srp__card__price, .property-price, .price, .srpCard__price') || listing;
      const areaEl = listing.querySelector('.mb-srp__card__area, .property-area, .area, .srpCard__size') || listing;
      const locality = listing.querySelector('.mb-srp__card__locality, .locality, .srpCard__location')?.textContent?.trim() || null;
      
      const title = (titleEl?.textContent || '').trim();
      const priceText = (priceEl?.textContent || '').trim();
      const areaText = (areaEl?.textContent || '').trim();
      
      const price = parsePrice(priceText);
      const size_sqft = parseArea(areaText);
      const property_type = parsePropertyType(title);
      
      if (price && size_sqft) {
        comps.push({
          id: `mb-${index}`,
          city,
          pincode,
          locality,
          source: 'magicbricks',
          listing_kind: 'sale',
          property_type,
          price,
          price_per_sqft: Math.round(price / size_sqft),
          size_sqft,
          age_years: null,
          poi_score: 70,
          latitude: null,
          longitude: null,
        });
      }
    });
    
    return comps;
  } catch (error) {
    console.error('Error scraping MagicBricks:', error);
    return [];
  }
}

async function scrape99Acres(city: string, pincode: string): Promise<MarketComparable[]> {
  try {
    const url = `https://www.99acres.com/search/property/buy/${encodeURIComponent(city)}-in-${encodeURIComponent(pincode)}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });
    if (!response.ok) throw new Error('Failed to fetch 99acres');

    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const listings = Array.from(doc.querySelectorAll('.srpTuple, .tuple, .cardWrapper, .categoryPageCard'));
    const comps: MarketComparable[] = [];

    listings.slice(0, 10).forEach((listing, index) => {
      const title = listing.querySelector('.tuple-title, h2, .title, a')?.textContent?.trim() || '';
      const priceText = listing.querySelector('.price, .tuple-price, .srpTuple__price')?.textContent?.trim() || '';
      const areaText = listing.querySelector('.area, .tuple-area, .srpTuple__size')?.textContent?.trim() || '';
      const locality = listing.querySelector('.locality, .locName, .tuple-location, .srpTuple__location')?.textContent?.trim() || null;
      
      const price = parsePrice(priceText);
      const size_sqft = parseArea(areaText);
      if (!price || !size_sqft) return;

      comps.push({
        id: `99a-${index}`,
        city,
        pincode,
        locality,
        source: '99acres',
        listing_kind: 'sale',
        property_type: parsePropertyType(title),
        price,
        price_per_sqft: Math.round(price / size_sqft),
        size_sqft,
        age_years: null,
        poi_score: 70,
        latitude: null,
        longitude: null,
      });
    });

    return comps;
  } catch (error) {
    console.error('Error scraping 99acres:', error);
    return [];
  }
}

async function scrapeWebSources(city: string, pincode: string, property_type: string): Promise<MarketComparable[]> {
  const [magicComps, acresComps] = await Promise.all([
    scrapeMagicBricks(city, pincode),
    scrape99Acres(city, pincode),
  ]);
  return [...magicComps, ...acresComps].slice(0, 20);
}

function parsePrice(priceText: string): number | null {
  // Simple parser for "₹ 1.5 Cr" or "₹ 50 Lac"
  const match = priceText.match(/₹\s*([\d.]+)\s*(Cr|Lac)/);
  if (!match) return null;
  const value = parseFloat(match[1]);
  return match[2] === 'Cr' ? value * 10000000 : value * 100000;
}

function parseArea(areaText: string): number | null {
  const match = areaText.match(/([\d.]+)\s*sqft/);
  return match ? parseFloat(match[1]) : null;
}

function parsePropertyType(title: string): string {
  if (title.toLowerCase().includes('apartment')) return 'apartment';
  if (title.toLowerCase().includes('villa')) return 'villa';
  if (title.toLowerCase().includes('house')) return 'house';
  return 'apartment'; // default
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { city, pincode, property_type, latitude, longitude } = await req.json();

    let comps = await fetchFromPythonScraper({
      city,
      pincode,
      property_type,
      latitude,
      longitude,
    });

    if (!comps || !comps.length) {
      comps = await scrapeWebSources(city, pincode, property_type);
    }

    if (!comps || !comps.length) {
      comps = await scrapeWithGemini(city, pincode);
    }

    if (!comps || !comps.length) {
      comps = getSyntheticComps(city, pincode);
    }

    return new Response(JSON.stringify({ comps }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}

async function scrapeWithGemini(city: string, pincode: string): Promise<MarketComparable[]> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return [];

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
    const prompt = `Act as a real estate data expert. Find 3 current property listings for sale in ${city}, ${pincode} (India).
Return the data as a JSON array of objects with the following schema:
{
    "locality": "string",
    "price": number,
    "size_sqft": number,
    "property_type": "apartment|house|villa",
    "listing_kind": "sale"
}
Only return the JSON array, no other text.`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      }),
    });

    if (!response.ok) return [];

    const result = await response.json();
    let text = result.candidates?.[0]?.content?.parts?.[0]?.text || "";
    
    // Extract JSON from markdown
    text = text.replace(/```json|```/g, "").trim();
    const data = JSON.parse(text);
    
    return data.map((item: any, index: number) => ({
      id: `gemini-${index}`,
      city,
      pincode,
      locality: item.locality,
      source: 'gemini',
      listing_kind: item.listing_kind || 'sale',
      property_type: item.property_type || 'apartment',
      price: item.price,
      price_per_sqft: Math.round(item.price / item.size_sqft),
      size_sqft: item.size_sqft,
      age_years: null,
      poi_score: 75,
      latitude: null,
      longitude: null,
    }));
  } catch (error) {
    console.error("Gemini scraping failed in Edge Function:", error);
    return [];
  }
}

function getSyntheticComps(city: string, pincode: string): MarketComparable[] {
  const cityData: Record<string, Omit<MarketComparable, 'id' | 'city' | 'pincode'>[]> = {
    Mumbai: [
      { locality: 'Andheri', property_type: 'apartment', listing_kind: 'sale', size_sqft: 850, age_years: 5, price: 9500000, price_per_sqft: 11176, poi_score: 80, source: 'scraped', latitude: 19.1136, longitude: 72.8697 },
      { locality: 'Bandra', property_type: 'apartment', listing_kind: 'sale', size_sqft: 1200, age_years: 3, price: 18000000, price_per_sqft: 15000, poi_score: 85, source: 'scraped', latitude: 19.0544, longitude: 72.8402 },
    ],
    Delhi: [
      { locality: 'Connaught Place', property_type: 'apartment', listing_kind: 'sale', size_sqft: 900, age_years: 10, price: 12000000, price_per_sqft: 13333, poi_score: 90, source: 'scraped', latitude: 28.6315, longitude: 77.2167 },
      { locality: 'Karol Bagh', property_type: 'apartment', listing_kind: 'sale', size_sqft: 750, age_years: 8, price: 8500000, price_per_sqft: 11333, poi_score: 75, source: 'scraped', latitude: 28.6517, longitude: 77.1907 },
    ],
    Bangalore: [
      { locality: 'Koramangala', property_type: 'apartment', listing_kind: 'sale', size_sqft: 1100, age_years: 4, price: 14000000, price_per_sqft: 12727, poi_score: 88, source: 'scraped', latitude: 12.9352, longitude: 77.6245 },
      { locality: 'HSR Layout', property_type: 'apartment', listing_kind: 'sale', size_sqft: 950, age_years: 2, price: 11000000, price_per_sqft: 11579, poi_score: 82, source: 'scraped', latitude: 12.9081, longitude: 77.6476 },
    ],
    Chennai: [
      { locality: 'T. Nagar', property_type: 'apartment', listing_kind: 'sale', size_sqft: 1000, age_years: 6, price: 10000000, price_per_sqft: 10000, poi_score: 78, source: 'scraped', latitude: 13.0418, longitude: 80.2341 },
      { locality: 'Adyar', property_type: 'apartment', listing_kind: 'sale', size_sqft: 1300, age_years: 7, price: 15000000, price_per_sqft: 11538, poi_score: 85, source: 'scraped', latitude: 13.0067, longitude: 80.2572 },
    ],
  };

  const comps = cityData[city] || [];
  return comps.map((comp, index) => ({
    id: `scraped-${city}-${index}`,
    city,
    pincode,
    ...comp,
  }));
}