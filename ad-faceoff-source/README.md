# Ad Faceoff

An opt-in creative-comparison demo. Viewers spend 18 seconds with two illustrated fictional product stories, choose the product they would be more likely to try (or neither), and say what caught their attention. A brand view shows live aggregate responses.

## Stack

- Static HTML, CSS, and JavaScript
- Supabase Postgres for campaigns, creatives, responses, and aggregate metrics
- Supabase Realtime for live dashboard updates

## Run locally

From this folder, run `python3 -m http.server 8000`, then open `http://localhost:8000`.

## Data

The demo stores a choice, one attention-reason selection, exposure duration, and submission time. It does not collect names, emails, or contact details. Individual response rows are not readable by the browser; the advertiser view reads aggregate metrics only. Results are self-reported directional signals, not purchase behavior or representative research.

The sample brands and product claims are fictional. The browser uses the Supabase publishable key in config.js; table access is constrained by row-level security.
