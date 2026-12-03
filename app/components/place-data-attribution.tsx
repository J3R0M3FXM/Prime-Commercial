export default function PlaceDataAttribution() {
  // Publish the local-index download link only after its service is live.
  if (import.meta.env?.VITE_PRIME_PLACES_ENABLED !== "1") return null;
  return <p className="font-mono text-[10px] leading-4 text-gray-500 break-words">
    Luzon Index: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">© OpenStreetMap contributors</a>
    {' · '}<a href="https://prime-places.jerome-businessplatform.workers.dev/data/luzon.jsonl.gz" target="_blank" rel="noopener noreferrer" className="underline">Open Data</a>
  </p>;
}
