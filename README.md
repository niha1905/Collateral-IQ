# Collateral IQ: AI-Powered Collateral Valuation & Resale Liquidity Engine

**Collateral IQ** is an advanced "Bloomberg Terminal" for real estate collateral, designed specifically for NBFCs (Non-Banking Financial Companies) and secured lenders. It transforms fragmented, broker-led property appraisals into a data-driven, auditable, and real-time intelligence workflow.

---

## 🚀 Key Features

### 1. Intelligent Geocoding & Enrichment
- **Multi-Source Geocoding**: Utilizes Nominatim, Google Gemini, and client-side fallbacks to ensure every property is precisely mapped.
- **POI Proximity Scoring**: Ingests real-time data from OpenStreetMap (Overpass API) to score neighborhood infrastructure (schools, hospitals, transit).
- **Live Comparable Scraping**: Dynamically fetches market listings from MagicBricks, 99Acres, and Gemini AI to build a real-time price context.

### 2. Decision-Grade Valuation Engine
- **Market & Distress Bands**: Computes P10–P90 valuation ranges instead of single-point estimates, explicitly modeling market uncertainty.
- **Income Layer**: Integrates rental yield proxies to cross-validate capital values against income potential.
- **Deterministic Rationale**: Every valuation includes a human-readable list of "Key Drivers" (e.g., proximity to metro, aging asset depreciation) for underwriter review.

### 3. Resale Liquidity & Risk Analysis
- **Resale Potential Index (RPI)**: A 0–100 score quantifying asset desirability and buyer pool depth.
- **Time-to-Liquidate**: Calibrated estimates for how long it would take to exit the collateral in various market conditions.
- **Risk Flags**: Automated detection of fraud or misrepresentation (e.g., size outliers, yield mismatch, locality-type mismatch).

### 4. Portfolio Monitoring & ALM
- **Batch Re-valuation**: Periodically re-marks the entire collateral portfolio against live market shifts.
- **LTV Breach Alerts**: Identifies loans where the current market value has dropped below risk thresholds.
- **Stress Testing**: Tools to simulate market "drifts" and assess portfolio-wide liquidity coverage.

---

## 🛠️ Technology Stack

- **Frontend**: React 18, Vite, Tailwind CSS, Shadcn UI, Lucide Icons.
- **Maps**: Leaflet.js with local CSS optimization.
- **Backend**: Supabase (PostgreSQL, Edge Functions, Auth, Storage).
- **AI/ML**: Google Gemini 1.5 Flash (for geocoding and data extraction), Deno DOM.
- **Data**: OpenStreetMap (Nominatim & Overpass API).

---

## 📦 Getting Started

### Prerequisites
- Node.js (v18+)
- Supabase CLI
- Gemini API Key

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/your-repo/collateral-iq.git
   cd collateral-iq
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Environment Setup**:
   Create a `.env` file in the root and add:
   ```env
   VITE_SUPABASE_URL=your_supabase_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   VITE_GEMINI_API_KEY=your_gemini_api_key
   ```

4. **Supabase Secrets**:
   Set the Gemini key for Edge Functions:
   ```bash
   supabase secrets set GEMINI_API_KEY=your_gemini_api_key
   ```

5. **Run Locally**:
   ```bash
   npm run dev
   ```

---

## 👥 Team SRMIST
- **Nihaarika S**
- **Pearl Rubyth Thomas**
- **Sai Krisha D**

*Developed for the NBFC Secured Lending Hackathon.*
