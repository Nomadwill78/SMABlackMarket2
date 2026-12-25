# Southern Black Economy Dashboard

## What is live and what is sample

**Memphis** combines live government figures with illustrative sample values. Every card says which it is: a green **Live data** badge with the data year, or an amber **Sample** badge. The bar at the top of the page lists every live source with a link to the exact API query, and the CSV export repeats that list.

**Birmingham and Atlanta** still use illustrative sample values only (stored in `constants.ts`). Do not use sample values for funding, investment, or policy decisions.

### Live sources (Memphis, TN-MS-AR metro, CBSA 32820)

| Dashboard figure | Source | Series |
| --- | --- | --- |
| Black and White (non-Hispanic) unemployment rate, labor force participation | U.S. Census Bureau, ACS 1-Year | Table S2301 (rows found by label each year) |
| Median household income by race | U.S. Census Bureau, ACS 1-Year | B19013B, B19013H |
| Homeownership rate by race | U.S. Census Bureau, ACS 1-Year | B25003B, B25003H |
| Population, Black share | U.S. Census Bureau, ACS 1-Year | B01003, B02001 |
| National Black benchmarks (unemployment, income, homeownership) | ACS 1-Year, United States | same tables |
| Unemployment and income trend charts | ACS 1-Year, 2015 to latest (no 2020 release) | same tables |
| Black-owned share of employer businesses | U.S. Census Bureau, Annual Business Survey | `abscs`, FIRMPDEMP |
| Neighborhood hotspots (ZIP 38114, ZIP 38116, Germantown city) | U.S. Census Bureau, ACS 5-Year | B01003, B19013, B25003, B23025 |
| Metro unemployment rate and total nonfarm jobs, all workers | U.S. Bureau of Labor Statistics | LAUS `LAUMT473282000000003`, CES `SMU47328200000000001` |

### Still sample

Underemployment (U-6) and discouraged workers by race, net worth, business equity, loan denial and other capital figures, sector multipliers and leakage, contract opportunities (RFPs), anchors and partners, policy scenarios, and the net worth trend.

### How it works

- `api/memphis-live.ts` is a Vercel serverless function. It calls the Census and BLS APIs on the server and returns one JSON object. Vercel's edge caches the answer for 24 hours (and serves the cached copy for up to 7 days while refreshing), so the agencies are called rarely.
- `services/liveMemphis.ts` loads that JSON in the browser and lays the live figures over the Memphis sample bundle.
- **Missing data:** if a source fails, returns "not available", or a Census table's labels don't match what the code expects, that figure is left out and the card keeps its sample value with a **Sample** badge. If the whole service is unreachable, the page says so in the top bar and every figure shows as sample.
- Retrieval time is shown in the top bar ("Retrieved ...") and in the CSV export.

### Optional API keys

Both APIs work without keys at low volume. Keys raise the limits and are recommended for a public site:

- `CENSUS_API_KEY`: free from the Census Bureau's API key signup page.
- `BLS_API_KEY`: free from the BLS registration page. Without it the function uses BLS API v1 (25 requests a day per server address); with it, v2 (500 a day).

Add them in Vercel under Project Settings > Environment Variables, then redeploy.

## Development

Run `npm install`, then `npm run dev`. `npm run dev` serves only the front end, so Memphis will show "Live data unavailable" locally; use `vercel dev` to run the `/api` function too. Validate with `npm run build`.
