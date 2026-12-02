// Plain Google Maps links (no API key needed). They open the Maps app/site only when the user taps them.
const ok = (n: number, max: number) => Number.isFinite(n) && Math.abs(n) <= max;
export function mapsPointUrl(lat: number, lng: number): string | null {
  return ok(lat, 90) && ok(lng, 180) ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : null;
}
export function mapsDirectionsUrl(origin: string, destination: string): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}
