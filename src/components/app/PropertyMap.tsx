import { useMemo } from "react";
import { MapContainer, TileLayer, Marker, Circle, CircleMarker, Popup } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { inr } from "@/lib/engine/valuation";

const subjectIcon = L.divIcon({
  className: "",
  html: `<div style="width:18px;height:18px;border-radius:50%;background:hsl(174 78% 48%);box-shadow:0 0 0 4px hsl(174 78% 48% / 0.25);border:2px solid #061018"></div>`,
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

export type MapComp = {
  id: string;
  latitude: number | null;
  longitude: number | null;
  price: number;
  price_per_sqft?: number | null;
  size_sqft: number;
  listing_kind: string;
  property_type: string;
  poi_score?: number | null;
  locality?: string | null;
  source?: string | null;
};

type LiquidityTier = "high" | "medium" | "low";

const liquidityColors: Record<LiquidityTier, string> = {
  high: "hsl(142 72% 42%)",
  medium: "hsl(38 95% 50%)",
  low: "hsl(0 72% 55%)",
};

function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function getLiquidityTier(comp: MapComp, distance: number): LiquidityTier {
  const poi = comp.poi_score ?? 55;
  const saleBoost = comp.listing_kind === "sale" ? 8 : 0;
  const score = poi + saleBoost - distance * 9;
  if (score >= 72) return "high";
  if (score >= 52) return "medium";
  return "low";
}

export function PropertyMap({
  center,
  comps,
  radiusKm = 1.5,
  height = 360,
  resalePotentialIndex,
}: {
  center: { lat: number; lon: number };
  comps: MapComp[];
  radiusKm?: number;
  height?: number;
  resalePotentialIndex?: number | null;
}) {
  const spatial = useMemo(() => {
    const geocoded = comps
      .filter((c) => c.latitude != null && c.longitude != null)
      .map((comp) => {
        const distance = distanceKm(center, { lat: Number(comp.latitude), lon: Number(comp.longitude) });
        return { ...comp, distance, tier: getLiquidityTier(comp, distance) };
      })
      .sort((a, b) => a.distance - b.distance);

    const nearby = geocoded.filter((c) => c.distance <= radiusKm);
    const saleNearby = nearby.filter((c) => c.listing_kind === "sale");
    const avgPoi = nearby.length
      ? Math.round(nearby.reduce((sum, c) => sum + (c.poi_score ?? 55), 0) / nearby.length)
      : 55;
    const densityScore = Math.min(100, Math.round((nearby.length / 12) * 100));
    const liquidityScore = Math.round(
      (resalePotentialIndex ?? avgPoi) * 0.45 +
      avgPoi * 0.25 +
      densityScore * 0.3,
    );
    const tier: LiquidityTier = liquidityScore >= 72 ? "high" : liquidityScore >= 52 ? "medium" : "low";
    const medianPsf = median(
      saleNearby
        .map((c) => Number(c.price_per_sqft || c.price / c.size_sqft))
        .filter((value) => Number.isFinite(value) && value > 0),
    );

    return {
      geocoded,
      nearby,
      avgPoi,
      densityScore,
      liquidityScore,
      tier,
      medianPsf,
      nearestDistance: geocoded[0]?.distance ?? null,
    };
  }, [center, comps, radiusKm, resalePotentialIndex]);

  return (
    <div className="space-y-3">
      <div style={{ height }} className="overflow-hidden rounded-md border border-border">
        <MapContainer center={[center.lat, center.lon]} zoom={14} style={{ height: "100%", width: "100%" }} scrollWheelZoom={false}>
          <TileLayer
            attribution='&copy; OpenStreetMap contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <Circle
            center={[center.lat, center.lon]}
            radius={radiusKm * 1000}
            pathOptions={{ color: "hsl(174 78% 48%)", fillOpacity: 0.05 }}
          />
          <Circle
            center={[center.lat, center.lon]}
            radius={(radiusKm * 1000) / 2}
            pathOptions={{ color: "hsl(174 78% 48%)", fillOpacity: 0.025, dashArray: "6 6" }}
          />
          <Marker position={[center.lat, center.lon]} icon={subjectIcon}>
            <Popup>Subject property</Popup>
          </Marker>
          {spatial.geocoded.map((c) => {
            const color = liquidityColors[c.tier];
            return (
              <CircleMarker
                key={c.id}
                center={[Number(c.latitude), Number(c.longitude)]}
                radius={c.distance <= radiusKm ? 8 : 5}
                pathOptions={{
                  color: "#061018",
                  weight: 2,
                  fillColor: color,
                  fillOpacity: c.distance <= radiusKm ? 0.85 : 0.45,
                }}
              >
                <Popup>
                  <div className="text-xs space-y-1">
                    <div className="font-semibold capitalize">
                      {c.locality ?? c.property_type} - {c.listing_kind}
                    </div>
                    <div>{c.size_sqft} sqft - {inr(c.price)}</div>
                    <div>
                      {c.price_per_sqft
                        ? `Rs ${Number(c.price_per_sqft).toLocaleString("en-IN")}/sqft`
                        : "Price/sqft unavailable"}
                    </div>
                    <div>{c.distance.toFixed(2)} km from subject</div>
                    <div className="capitalize">Liquidity: {c.tier}</div>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
        </MapContainer>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-md border border-border/60 bg-background/40 p-3">
        <SpatialMetric
          label="Liquidity"
          value={spatial.tier.toUpperCase()}
          accent={liquidityColors[spatial.tier]}
          progress={spatial.liquidityScore}
        />
        <SpatialMetric
          label={`${radiusKm} km listings`}
          value={String(spatial.nearby.length)}
          progress={spatial.densityScore}
        />
        <SpatialMetric
          label="Infra proxy"
          value={`${spatial.avgPoi}/100`}
          progress={spatial.avgPoi}
        />
        <SpatialMetric
          label="Median sale"
          value={spatial.medianPsf ? `Rs ${Math.round(spatial.medianPsf).toLocaleString("en-IN")}/sqft` : "-"}
          sub={spatial.nearestDistance != null ? `Nearest ${spatial.nearestDistance.toFixed(2)} km` : "No geocoded comps"}
        />
      </div>

      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <MapLegend label="High liquidity" color={liquidityColors.high} />
        <MapLegend label="Medium liquidity" color={liquidityColors.medium} />
        <MapLegend label="Low liquidity" color={liquidityColors.low} />
      </div>
    </div>
  );
}

function SpatialMetric({
  label,
  value,
  progress,
  accent,
  sub,
}: {
  label: string;
  value: string;
  progress?: number;
  accent?: string;
  sub?: string;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="flex items-center gap-2">
        {accent ? (
          <Badge variant="outline" style={{ borderColor: accent, color: accent }}>
            {value}
          </Badge>
        ) : (
          <div className="truncate text-sm font-semibold tabular-nums">{value}</div>
        )}
      </div>
      {progress != null ? <Progress value={progress} className="h-1.5" /> : null}
      {sub ? <div className="truncate text-[11px] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function MapLegend({ label, color }: { label: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full border border-background" style={{ background: color }} />
      {label}
    </span>
  );
}
