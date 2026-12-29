/* Map provider configuration (build-time). Nothing is shipped by default: without VITE_MAP_TILE_URL the chat shows
   coordinates and an "Open in maps" link instead of a map preview.
   VITE_MAP_TILE_URL        e.g. https://tiles.example.org/{z}/{x}/{y}.png — a provider the owner is entitled to use.
                            The public openstreetmap.org tile servers must NOT be used: their policy forbids app traffic.
   VITE_MAP_ATTRIBUTION     text shown on the preview (the provider's required credit).
   VITE_MAPS_LINK_TEMPLATE  the "Open in maps" link, with {lat} and {lng}; defaults to a plain openstreetmap.org link
                            (a link, not tile traffic). */
export const MAP_TILE_URL = import.meta.env?.VITE_MAP_TILE_URL || ''
export const MAP_ATTRIBUTION = import.meta.env?.VITE_MAP_ATTRIBUTION || ''
export const MAPS_LINK_TEMPLATE = import.meta.env?.VITE_MAPS_LINK_TEMPLATE || undefined
export const TILES_ENABLED = !!MAP_TILE_URL
