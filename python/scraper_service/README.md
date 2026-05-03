# Python Scraper Service

This service provides a Python-backed scraping and mapping endpoint for property comparables.
It scrapes multiple Indian listing sites including MagicBricks, 99acres, and Housing.com.

## Install

```bash
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```

## Run

```bash
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

## Local integration

Set `PYTHON_SCRAPER_URL` to point at the running Python service before running the Supabase Edge Function or app.

Example environment variable:

```powershell
$env:PYTHON_SCRAPER_URL = 'http://localhost:8000'
```

The Supabase function will call `/scrape` when the URL is configured.
