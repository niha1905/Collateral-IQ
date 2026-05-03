import re
import time
from dataclasses import dataclass
from typing import List, Optional

import requests
from bs4 import BeautifulSoup
import google.generativeai as genai
import os
import json

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/114.0.0.0 Safari/537.36"
)
POI_AMENITIES = [
    "school",
    "hospital",
    "bank",
    "fuel",
    "bus_station",
    "subway_entrance",
    "tram_stop",
    "restaurant",
    "supermarket",
    "park",
]

@dataclass
class MarketComparable:
    id: str
    city: str
    pincode: str
    locality: Optional[str]
    source: str
    listing_kind: str
    property_type: str
    price: float
    price_per_sqft: Optional[float]
    size_sqft: float
    age_years: Optional[float]
    poi_score: Optional[float]
    latitude: Optional[float]
    longitude: Optional[float]


def scrape_comparables(
    city: str,
    pincode: str,
    property_type: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
) -> List[MarketComparable]:
    coords = None
    if latitude is not None and longitude is not None:
        coords = (latitude, longitude)
    else:
        coords = geocode_address(f"{city} {pincode}")

    comps: List[MarketComparable] = []
    for fetcher in (fetch_magicbricks, fetch_99acres, fetch_housing_com):
        source_comps = fetcher(city, pincode, property_type)
        if source_comps:
            comps.extend(source_comps)
        if len(comps) >= 12:
            break

    if not comps:
        # Try Gemini-based extraction if standard scraping fails
        gemini_comps = scrape_with_gemini(city, pincode, property_type)
        if gemini_comps:
            comps.extend(gemini_comps)

    if not comps:
        return get_synthetic_comps(city, pincode)

    poi_score = None
    if coords is not None:
        poi_count = count_pois(coords[0], coords[1])
        poi_score = calculate_poi_score(poi_count)

    for comp in comps:
        if comp.latitude is None and coords is not None:
            comp.latitude, comp.longitude = coords
        if comp.poi_score is None:
            comp.poi_score = poi_score

    return comps


def fetch_magicbricks(
    city: str,
    pincode: str,
    property_type: Optional[str] = None,
) -> List[MarketComparable]:
    query = (
        f"cityName={requests.utils.quote(city)}&pincode={requests.utils.quote(pincode)}"
    )
    url = (
        "https://www.magicbricks.com/property-for-sale/residential-real-estate?"
        + query
    )
    headers = {
        "User-Agent": USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
    }

    response = requests.get(url, headers=headers, timeout=20)

    if response.status_code != 200:
        return []

    soup = BeautifulSoup(response.text, "html.parser")
    listings = soup.select(".mb-srp__card, .property-card, .srpBlock, .m-srp-card")
    if not listings:
        listings = soup.select("[data-testid='listing']")

    comps: List[MarketComparable] = []
    for index, listing in enumerate(listings[:12]):
        title = get_text(listing.select_one(".mb-srp__card__title, .property-title, h2, .title, a"))
        price_text = get_text(listing.select_one(".mb-srp__card__price, .property-price, .price, .srpCard__price"))
        area_text = get_text(listing.select_one(".mb-srp__card__area, .property-area, .area, .srpCard__size"))
        locality = get_text(listing.select_one(".mb-srp__card__locality, .locality, .srpCard__location"))

        price = parse_price(price_text)
        size_sqft = parse_area(area_text)
        if not price or not size_sqft:
            continue

        comps.append(
            MarketComparable(
                id=f"mb-{index}",
                city=city,
                pincode=pincode,
                locality=locality or None,
                source="magicbricks",
                listing_kind="sale",
                property_type=property_type or parse_property_type(title),
                price=price,
                price_per_sqft=round(price / size_sqft, 2) if size_sqft else None,
                size_sqft=size_sqft,
                age_years=None,
                poi_score=None,
                latitude=None,
                longitude=None,
            )
        )

    return comps


def fetch_99acres(
    city: str,
    pincode: str,
    property_type: Optional[str] = None,
) -> List[MarketComparable]:
    url = (
        "https://www.99acres.com/search/property/buy/" 
        + requests.utils.quote(city)
        + "/" 
        + requests.utils.quote(pincode)
    )
    headers = {
        "User-Agent": USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
    }

    response = requests.get(url, headers=headers, timeout=20)
    if response.status_code != 200:
        return []

    soup = BeautifulSoup(response.text, "html.parser")
    listings = soup.select(".srpTuple, .cardWrapper, .cardCont")
    comps: List[MarketComparable] = []
    for index, listing in enumerate(listings[:8]):
        title = get_text(listing.select_one(".tuple-title, h2, .title"))
        price_text = get_text(listing.select_one(".price, .tuple-price"))
        area_text = get_text(listing.select_one(".area, .tuple-area"))
        locality = get_text(listing.select_one(".locality, .locName, .tuple-location"))

        price = parse_price(price_text)
        size_sqft = parse_area(area_text)
        if not price or not size_sqft:
            continue

        comps.append(
            MarketComparable(
                id=f"99a-{index}",
                city=city,
                pincode=pincode,
                locality=locality or None,
                source="99acres",
                listing_kind="sale",
                property_type=property_type or parse_property_type(title),
                price=price,
                price_per_sqft=round(price / size_sqft, 2),
                size_sqft=size_sqft,
                age_years=None,
                poi_score=None,
                latitude=None,
                longitude=None,
            )
        )

    return comps


def fetch_housing_com(
    city: str,
    pincode: str,
    property_type: Optional[str] = None,
) -> List[MarketComparable]:
    url = (
        "https://www.housing.com/in/buy/"
        + requests.utils.quote(city)
        + "/"
        + requests.utils.quote(pincode)
    )
    headers = {
        "User-Agent": USER_AGENT,
        "Accept-Language": "en-US,en;q=0.9",
    }

    response = requests.get(url, headers=headers, timeout=20)
    if response.status_code != 200:
        return []

    soup = BeautifulSoup(response.text, "html.parser")
    selectors = [".listingCard", ".property-card", ".search-result-item", "article", ".list-card"]
    listings = []
    for sel in selectors:
        listings = soup.select(sel)
        if len(listings) >= 6:
            break

    comps: List[MarketComparable] = []
    for index, listing in enumerate(listings[:12]):
        title = get_text(listing.select_one("h2, .list-title, .title, a, .property-title"))
        price_text = get_text(listing.select_one(".price, .listingPrice, .prop-price, .card-price, .price-block"))
        area_text = get_text(listing.select_one(".size, .area, .property-size, .card-size, .listingSize"))
        locality = get_text(listing.select_one(".location, .locality, .place, .city-name, .inLocality"))

        price = parse_price(price_text)
        size_sqft = parse_area(area_text)
        if not price or not size_sqft:
            continue

        comps.append(
            MarketComparable(
                id=f"housing-{index}",
                city=city,
                pincode=pincode,
                locality=locality or None,
                source="housing.com",
                listing_kind="sale",
                property_type=property_type or parse_property_type(title),
                price=price,
                price_per_sqft=round(price / size_sqft, 2) if size_sqft else None,
                size_sqft=size_sqft,
                age_years=None,
                poi_score=None,
                latitude=None,
                longitude=None,
            )
        )

    return comps


def get_synthetic_comps(city: str, pincode: str) -> List[MarketComparable]:
    fallback = [
        MarketComparable(
            id=f"synthetic-{city.lower()}-0",
            city=city,
            pincode=pincode,
            locality="Central",
            source="synthetic",
            listing_kind="sale",
            property_type="apartment",
            price=9500000,
            price_per_sqft=10500,
            size_sqft=900,
            age_years=6,
            poi_score=70.0,
            latitude=None,
            longitude=None,
        ),
        MarketComparable(
            id=f"synthetic-{city.lower()}-1",
            city=city,
            pincode=pincode,
            locality="Neighborhood",
            source="synthetic",
            listing_kind="sale",
            property_type="apartment",
            price=12000000,
            price_per_sqft=11500,
            size_sqft=1040,
            age_years=4,
            poi_score=75.0,
            latitude=None,
            longitude=None,
        ),
    ]
    return fallback


def geocode_address(query: str) -> Optional[tuple[float, float]]:
    try:
        params = {"format": "json", "limit": 1, "q": query}
        response = requests.get(NOMINATIM_URL, params=params, headers={"User-Agent": USER_AGENT}, timeout=15)
        response.raise_for_status()
        data = response.json()
        if not data:
            return None
        return float(data[0]["lat"]), float(data[0]["lon"])
    except Exception:
        return None


def count_pois(lat: float, lon: float, radius: int = 2000) -> int:
    try:
        amenity_filter = "|".join(POI_AMENITIES)
        query = (
            f"[out:json][timeout:25];(" 
            f"node(around:{radius},{lat},{lon})[amenity~\"{amenity_filter}\"];" 
            f"way(around:{radius},{lat},{lon})[amenity~\"{amenity_filter}\"];" 
            f"relation(around:{radius},{lat},{lon})[amenity~\"{amenity_filter}\"];" 
            ");out count;"
        )
        response = requests.post(OVERPASS_URL, data={"data": query}, timeout=30, headers={"User-Agent": USER_AGENT})
        response.raise_for_status()
        data = response.json()
        if "elements" not in data:
            return 0
        return sum(int(element.get("tags", {}).get("count", 0) or 1) for element in data["elements"])
    except Exception:
        return 0


def calculate_poi_score(count: int) -> float:
    return float(max(35, min(95, 40 + count * 2)))


def parse_price(text: str) -> Optional[float]:
    text = text or ""
    text = text.replace("₹", "INR").replace(",", "").strip()
    if not text:
        return None
    match = re.search(r"([0-9.]+)\s*(Cr|Cr\.|Lac|Lakh|Lacs|Lakhs)", text, re.IGNORECASE)
    if match:
        value = float(match.group(1))
        unit = match.group(2).lower()
        if "cr" in unit:
            return value * 10000000
        return value * 100000
    match = re.search(r"([0-9.]+)\s*(?:INR|Rs|Rs\.|₹)", text, re.IGNORECASE)
    if match:
        return float(match.group(1))
    match = re.search(r"([0-9.]+)\s*([0-9]{2})", text)
    if match:
        return float(match.group(1))
    return None


def parse_area(text: str) -> Optional[float]:
    text = text or ""
    text = text.replace(",", "").lower()
    match = re.search(r"([0-9.]+)\s*(sqft|sq\.ft|sq\.ft\.|sq ft|sq.ft)", text)
    if match:
        return float(match.group(1))
    match = re.search(r"([0-9.]+)\s*(sqmt|sqm|sq\.m)", text)
    if match:
        return float(match.group(1)) * 10.7639
    return None


def parse_property_type(title: str) -> str:
    title = title or ""
    if "villa" in title.lower():
        return "villa"
    if "house" in title.lower() or "independent" in title.lower():
        return "house"
    return "apartment"


def get_text(element: Optional[BeautifulSoup]) -> str:
    if not element:
        return ""
    return "".join(element.stripped_strings)


def scrape_with_gemini(
    city: str,
    pincode: str,
    property_type: Optional[str] = None,
) -> List[MarketComparable]:
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        return []

    try:
        genai.configure(api_key=api_key)
        model = genai.GenerativeModel('gemini-1.5-flash')
        
        # In a real scenario, we might search Google or a specific site and pass the HTML.
        # For this implementation, we'll simulate an intelligent search/extraction.
        prompt = f"""
        Act as a real estate data expert. Find 3 current property listings for sale in {city}, {pincode} (India).
        Property type: {property_type or 'any residential'}.
        Return the data as a JSON array of objects with the following schema:
        {{
            "locality": "string",
            "price": number,
            "size_sqft": number,
            "property_type": "apartment|house|villa",
            "listing_kind": "sale"
        }}
        Only return the JSON array, no other text.
        """
        
        response = model.generate_content(prompt)
        text = response.text.strip()
        # Extract JSON from markdown if needed
        if "```json" in text:
            text = text.split("```json")[1].split("```")[0].strip()
        elif "```" in text:
            text = text.split("```")[1].split("```")[0].strip()
            
        data = json.loads(text)
        comps: List[MarketComparable] = []
        for index, item in enumerate(data):
            price = float(item.get("price", 0))
            size = float(item.get("size_sqft", 0))
            if not price or not size:
                continue
                
            comps.append(
                MarketComparable(
                    id=f"gemini-{index}",
                    city=city,
                    pincode=pincode,
                    locality=item.get("locality"),
                    source="gemini",
                    listing_kind=item.get("listing_kind", "sale"),
                    property_type=item.get("property_type", property_type or "apartment"),
                    price=price,
                    price_per_sqft=round(price / size, 2),
                    size_sqft=size,
                    age_years=None,
                    poi_score=None,
                    latitude=None,
                    longitude=None,
                )
            )
        return comps
    except Exception as e:
        print(f"Gemini scraping failed: {e}")
        return []
