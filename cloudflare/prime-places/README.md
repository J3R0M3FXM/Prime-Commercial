# PRIME Places — Luzon

Private Cloudflare Worker + dedicated D1 full-text search index, with an R2-hosted open-data download. The existing authenticated `geoapifyAddress` endpoint calls this service first for both address and business autocomplete. The access token remains in server-side settings, never in the web bundle or APK. Missing configuration, empty matches, provider errors or unavailable index preserve the current fallback providers. Reverse geocoding, address verification, routing and live traffic remain on their existing providers.

## Coverage and provenance

The Luzon island group is explicitly the eight administrative regions: Metro Manila, Cordillera, Ilocos, Cagayan Valley, Central Luzon, CALABARZON, MIMAROPA and Bicol. This includes Palawan and the associated islands. Exact OSM administrative polygons decide inclusion; a northern-Philippines bounding rectangle alone is not sufficient because it includes parts of the Visayas.

`import-osm.py` uses the sparse-reference C++ extractor to read an official Geofabrik Philippines PBF, extracts the relevant regions and municipality/city and province polygons, filters POIs, addresses, localities and named streets to Luzon, and produces an inventory, SQLite validation database, SQL import and compressed public JSONL. A coordinate for an area or road is a representative point, not a verified entrance. OSM coverage is incomplete; the customer must still confirm the delivery pin. Records are not marked as verified customer addresses. No private customer address history is imported.

The importer retains OSM object IDs, source URLs, aliases, region and available address components, derives city/municipality and province context from administrative polygons where missing, and removes repeated geometry representations of the same OSM object and exact duplicate name/location/address records without merging distinct branches. Explicit abandoned/disused features are omitted. Untagged, outdated or recently closed businesses may remain and require future corrections. The source checksum, per-region totals and duplicate count appear in the generated inventory. Snapshot updates require a separately validated import; this release does not claim automatic data freshness.

Data is © OpenStreetMap contributors, licensed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The complete filtered search records and provenance are available through `/data/luzon.jsonl.gz`. This is a derivative public OSM database; preserve the license and attribution when redistributing. Application source and private customer/order records are separate.

## Build and release

Install `osmium-tool`, `clang`, `libosmium` and `libprotozero`. The extractor uses sparse reference sets so memory scales with selected objects rather than the largest OSM node ID. Download the dated PBF and verify its matching official MD5 before importing. Use a fresh directory outside both active repositories:

```sh
python cloudflare/prime-places/import-osm.py /external/philippines.osm.pbf /external/release/data --dataset osm-geofabrik-YYYYMMDD-luzon
node scripts/test-prime-places.mjs
npm run validate:miniapp
```

`manage-cloud.py prepare /external/release` creates only a dedicated D1 and private R2 bucket and records their IDs. It never upgrades a billing plan. The private Cloudflare credentials use the existing local credential loader; access tokens/state remain external and mode 0600. The generated Wrangler config contains resource IDs only.

The full initial Luzon import requires an active Workers Paid subscription; the importer checks the live subscription before writing. User approval alone does not mean Cloudflare accepted payment. After source validation and promotion, run `import`, then `poll`, `deploy`, and `verify` using the same external release directory. Do not blindly repeat a timed-out write: inspect the recorded Cloudflare import bookmark first. Import blocks only this dedicated database, not the existing commerce or admin databases. Stop on quota or storage failures; do not activate an incomplete index. Initial source/hash/region/count checks and successful real regional searches must precede activation.

Activate only by setting the server-side `prime_places_config` object to `{enabled:true,apiKey:<private Worker token>}`. Disable with `enabled:false` to restore the previous lookup behavior. Do not expose this setting through any public configuration endpoint. Keep the current dataset available until a replacement has passed validation. D1 search uses bound FTS queries, a bounded candidate set and short internal edge caching; only authenticated server requests can read search/health or upload a replacement public dataset. Existing TGCloud customer/admin authorization stays in front of the picker.

## Capacity

The database size, FTS indexes, actual rows read/written and current account usage determine whether Free quotas suffice. Do not interpret a compressed PBF size as the D1 database size. Do not change billing automatically or exhaust shared account quotas during routine refreshes. Cloudflare limits and API details should be rechecked before a later import.
