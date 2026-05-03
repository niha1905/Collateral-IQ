from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from ml_model import ModelPrediction, PredictionRequest, predict_property
from scraper import scrape_comparables

app = FastAPI(title="Property Insights Python Scraper")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8080",
        "http://127.0.0.1:8081",
        "http://localhost:8080",
        "http://localhost:8081",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ScrapeRequest(BaseModel):
    city: str
    pincode: str
    property_type: str | None = None
    latitude: float | None = None
    longitude: float | None = None

class ScrapeResponse(BaseModel):
    comps: list[dict]
    note: str | None = None

@app.get("/")
async def root():
    return {
        "service": "Property Insights Python Scraper",
        "status": "ok",
        "endpoints": {
            "docs": "/docs",
            "health": "/health",
            "predict": "POST /predict",
            "scrape": "POST /scrape",
        },
    }

@app.get("/health")
async def health():
    return {"status": "ok"}

@app.post("/scrape", response_model=ScrapeResponse)
async def scrape_endpoint(payload: ScrapeRequest):
    comps = scrape_comparables(
        city=payload.city,
        pincode=payload.pincode,
        property_type=payload.property_type,
        latitude=payload.latitude,
        longitude=payload.longitude,
    )
    if not comps:
        raise HTTPException(status_code=404, detail="No comparables found")

    return {
        "comps": [comp.dict() for comp in comps],
        "note": "Python scraper service returned comparables",
    }

@app.post("/predict", response_model=ModelPrediction)
async def predict_endpoint(payload: PredictionRequest):
    try:
        return predict_property(payload)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Model prediction failed: {exc}") from exc

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8010, log_level="info")
