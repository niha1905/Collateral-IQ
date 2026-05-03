// Free OpenStreetMap Nominatim geocoder (no key, but rate-limited).
export type GeocodeInput =
  | string
  | {
      address?: string | null;
      city?: string | null;
      pincode?: string | null;
    };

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

function buildGeocodeQueries(input: GeocodeInput) {
  if (typeof input === "string") {
    const query = cleanPart(input);
    const queries: string[] = [];
    pushUnique(queries, query);
    if (!/\bindia\b/i.test(query)) pushUnique(queries, `${query}, India`);
    return queries;
  }

  const address = cleanPart(input.address);
  const city = cleanPart(input.city);
  const pincode = cleanPart(input.pincode);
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

  return queries;
}

export async function geocodeAddress(input: GeocodeInput): Promise<{ lat: number; lon: number } | null> {
  const queries = buildGeocodeQueries(input);

  try {
    for (const query of queries) {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&addressdetails=0&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, {
        headers: {
          "Accept-Language": "en",
        },
      });
      if (!res.ok) {
        console.warn(`Nominatim returned ${res.status} for: ${query}`);
        continue;
      }
      const data = await res.json();
      if (!Array.isArray(data) || !data.length) {
        console.debug(`Nominatim no results for: ${query}`);
        continue;
      }
      return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon) };
    }
  } catch (error) {
    console.error("Geocode failed", error);
  }

  return null;
}
