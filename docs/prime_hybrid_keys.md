# PRIME Hybrid Address Provider Keys

This file documents the server-side key names used by the hybrid address lookup. Do not put live secrets in this file or commit them to Git.

## Provider order

1. PRIME Places private Luzon index
2. OpenWebNinja business autocomplete when configured
3. Geoapify autocomplete when `geoapify_api_key` is configured and the local index has no match
4. TomTom address search and reverse geocoding fallback

Geoapify is queried only from the server-side `geoapifyAddress` endpoint. The key is never returned to the Mini App or Admin APK. Search results are restricted to the Philippines and Luzon coordinate bounds before they are returned.

## Required setting

Store the key in the protected `system_settings` record:

```text
key: geoapify_api_key
value: {"apiKey":"<server-side Geoapify key>"}
```

The key must be entered through the protected configuration path once available. Never paste it into frontend code, a public environment variable, a screenshot, or this document.

## Attribution

Geoapify results are derived from OpenStreetMap and require the appropriate Geoapify/OpenStreetMap attribution. The result payload includes attribution metadata for the UI layer.

## Dataset note

The Geoapify Philippines locality archive is a supplementary source for city, town, village, and hamlet matching. It does not replace the private Luzon place index or provide complete business/building/entrance data.
