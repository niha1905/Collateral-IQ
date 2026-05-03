from __future__ import annotations

import json
import math
import warnings
from pathlib import Path
from typing import Any, Optional

import joblib
import numpy as np
import pandas as pd
from pydantic import BaseModel

warnings.filterwarnings("ignore", category=UserWarning)

ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = ROOT / "models"


class PredictionRequest(BaseModel):
    locality: Optional[str] = None
    builder: Optional[str] = None
    property_status: Optional[str] = "Ready to move"
    property_type: Optional[str] = "Apartment"
    area_sqft: float
    bedrooms: Optional[int] = None
    bathrooms: Optional[float] = None
    age_years: float = 5
    price_per_sqft: Optional[float] = None
    lat: Optional[float] = None
    lng: Optional[float] = None


class ModelPrediction(BaseModel):
    predicted_price: float
    predicted_price_inr: int
    price_range: list[int]
    price_per_sqft: float
    liquidity: str
    liquidity_confidence: float
    liquidity_proba: dict[str, float]
    rpi: float
    market_position: str
    locality_avg_price: float
    freshness_score: float
    is_new_construction: bool
    lat: Optional[float] = None
    lng: Optional[float] = None
    model_version: str = "local-pkl"


_valuation_model: Any | None = None
_liquidity_model: Any | None = None
_le_locality: Any | None = None
_le_liquidity: Any | None = None
_map_data: list[dict[str, Any]] | None = None


def _load_models() -> None:
    global _valuation_model, _liquidity_model, _le_locality, _le_liquidity, _map_data
    if _valuation_model is not None:
        return

    _valuation_model = joblib.load(MODELS_DIR / "valuation_model.pkl")
    _liquidity_model = joblib.load(MODELS_DIR / "liquidity_model.pkl")
    if hasattr(_valuation_model, "set_params"):
        _valuation_model.set_params(n_jobs=1)
    if hasattr(_liquidity_model, "set_params"):
        _liquidity_model.set_params(n_jobs=1)
    _le_locality = joblib.load(MODELS_DIR / "le_locality.pkl")
    _le_liquidity = joblib.load(MODELS_DIR / "le_liquidity.pkl")

    map_path = MODELS_DIR / "map_data.json"
    _map_data = json.loads(map_path.read_text()) if map_path.exists() else []


def _safe_text(value: Optional[str], fallback: str) -> str:
    cleaned = (value or "").strip()
    return cleaned or fallback


def _label_value(encoder: Any, value: str) -> int:
    classes = list(getattr(encoder, "classes_", []))
    if value in classes:
        return int(encoder.transform([value])[0])

    lower_map = {str(item).strip().lower(): item for item in classes}
    matched = lower_map.get(value.strip().lower())
    if matched is not None:
        return int(encoder.transform([matched])[0])

    return len(classes) // 2 if classes else 0


def _stable_bucket(value: str, buckets: int = 256) -> int:
    total = sum((index + 1) * ord(char) for index, char in enumerate(value.lower()))
    return total % buckets


def _locality_stats(locality: str) -> tuple[float, float, float, int]:
    _load_models()
    records = _map_data or []
    match = next((item for item in records if item.get("locality", "").lower() == locality.lower()), None)
    if not match:
      match = next((item for item in records if locality.lower() in item.get("locality", "").lower()), None)

    if match:
        avg = float(match.get("avg_price") or 93.83)
        median = float(match.get("median_price") or avg)
        listings = int(match.get("listings") or 1)
        # Some notebook exports rounded lakh values aggressively; guard against unusable stats.
        if avg > 2_000:
            avg = avg / 100_000
        if median > 2_000:
            median = median / 100_000
        if avg <= 1:
            avg = 93.83
        if median <= 1:
            median = avg
        return avg, median, max(1.0, avg * 0.28), listings

    return 93.83, 61.74, 113.61, 1


def _status_enc(status: str) -> int:
    value = status.lower()
    if "ready" in value:
        return 1
    if "under" in value or "construction" in value:
        return 0
    return 2


def _to_lakh_per_sqft(price_per_sqft: Optional[float]) -> Optional[float]:
    if price_per_sqft is None or not math.isfinite(price_per_sqft) or price_per_sqft <= 0:
        return None
    return price_per_sqft / 100_000 if price_per_sqft > 100 else price_per_sqft


def _features(payload: PredictionRequest) -> pd.DataFrame:
    _load_models()
    area = max(float(payload.area_sqft), 1.0)
    bedrooms = int(payload.bedrooms or max(1, round(area / 550)))
    bathrooms = float(payload.bathrooms or max(1, min(5, bedrooms)))
    age = max(float(payload.age_years or 0), 0.0)
    locality = _safe_text(payload.locality, "Unknown")
    builder = _safe_text(payload.builder, "Unknown")
    status = _safe_text(payload.property_status, "Ready to move")

    locality_mean, locality_median, locality_std, builder_portfolio_size = _locality_stats(locality)
    lakh_per_sqft = _to_lakh_per_sqft(payload.price_per_sqft)
    if lakh_per_sqft is None:
        lakh_per_sqft = max(0.01, locality_median / area)

    room_density = bedrooms / area
    bath_bed_ratio = bathrooms / max(bedrooms, 1)
    freshness_score = round(1 / (age + 1), 6)
    is_new = 1 if age <= 3 else 0
    is_ready = 1 if "ready" in status.lower() else 0
    estimated_price = lakh_per_sqft * area

    row = {
        "area_sqft": area,
        "bedrooms": bedrooms,
        "bathrooms": bathrooms,
        "age_years": age,
        "locality_enc": _label_value(_le_locality, locality),
        "builder_enc": _stable_bucket(builder),
        "status_enc": _status_enc(status),
        "price_per_sqft": lakh_per_sqft,
        "room_density": room_density,
        "bath_bed_ratio": bath_bed_ratio,
        "freshness_score": freshness_score,
        "is_new": is_new,
        "is_ready": is_ready,
        "locality_mean": locality_mean,
        "locality_median": locality_median,
        "locality_std": locality_std,
        "price_vs_locality_mean": estimated_price / max(locality_mean, 1),
        "builder_portfolio_size": builder_portfolio_size,
    }
    return pd.DataFrame([row])


def predict_property(payload: PredictionRequest) -> ModelPrediction:
    _load_models()
    frame = _features(payload)

    valuation_features = list(_valuation_model.feature_names_in_)
    liquidity_features = list(_liquidity_model.feature_names_in_)
    predicted_lakh = float(_valuation_model.predict(frame[valuation_features])[0])
    predicted_lakh = max(predicted_lakh, 1.0)

    liquidity_encoded = _liquidity_model.predict(frame[liquidity_features])[0]
    liquidity = str(_le_liquidity.inverse_transform([liquidity_encoded])[0])
    liquidity_proba_values = _liquidity_model.predict_proba(frame[liquidity_features])[0]
    liquidity_classes = [str(value) for value in _le_liquidity.classes_]
    liquidity_proba = {
        label: round(float(prob), 3)
        for label, prob in zip(liquidity_classes, liquidity_proba_values)
    }

    area = float(frame["area_sqft"].iloc[0])
    age = float(frame["age_years"].iloc[0])
    bathrooms = float(frame["bathrooms"].iloc[0])
    bedrooms = float(frame["bedrooms"].iloc[0])
    locality_mean = float(frame["locality_mean"].iloc[0])
    is_ready = bool(frame["is_ready"].iloc[0])
    is_new = bool(frame["is_new"].iloc[0])
    freshness_score = float(frame["freshness_score"].iloc[0])

    price_score = min(40, max(0, ((predicted_lakh - 12.83) / (1422 - 12.83)) * 40))
    freshness_rpi = max(0, (1 - age / 50) * 25)
    space_score = min(20, max(0, ((area - 500) / (5000 - 500)) * 20))
    quality_score = min(15, ((bedrooms + bathrooms) / 8) * 10 + (5 if is_ready else 0))
    rpi = round(min(100, price_score + freshness_rpi + space_score + quality_score), 1)

    predicted_inr = int(round(predicted_lakh * 100_000))
    return ModelPrediction(
        predicted_price=round(predicted_lakh, 2),
        predicted_price_inr=predicted_inr,
        price_range=[int(round(predicted_inr * 0.93)), int(round(predicted_inr * 1.07))],
        price_per_sqft=round(predicted_inr / area, 2),
        liquidity=liquidity,
        liquidity_confidence=round(float(np.max(liquidity_proba_values)), 3),
        liquidity_proba=liquidity_proba,
        rpi=rpi,
        market_position="Above average" if predicted_lakh > locality_mean else "Below average",
        locality_avg_price=round(locality_mean, 2),
        freshness_score=round(freshness_score, 3),
        is_new_construction=is_new,
        lat=payload.lat,
        lng=payload.lng,
    )
