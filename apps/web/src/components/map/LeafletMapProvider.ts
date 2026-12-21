import L from 'leaflet';
import { MapProvider, MapOptions, DiscoveryUser, ViewportBounds } from './MapProvider.js';

const OSM_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap contributors</a>';

// The key ends up in the public bundle, so it must be restricted by origin in MapTiler.
// Without a key the map falls back to CARTO tiles.
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY as string | undefined;

const TILES = MAPTILER_KEY
  ? {
      url: `https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}{r}.png?key=${MAPTILER_KEY}`,
      attribution: `<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">&copy; MapTiler</a> ${OSM_ATTRIBUTION}`,
    }
  : {
      url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      attribution: `${OSM_ATTRIBUTION} <a href="https://carto.com/attributions" target="_blank" rel="noopener">&copy; CARTO</a>`,
    };

export class LeafletMapProvider implements MapProvider {
  private map: L.Map | null = null;
  private currentUserMarker: L.Marker | null = null;
  private markersMap: Map<number, L.Marker> = new Map();
  private options: MapOptions | null = null;

  initialize(container: HTMLDivElement, options: MapOptions): void {
    this.options = options;

    // Create Leaflet map instance
    this.map = L.map(container, {
      zoomControl: false, // Position custom zoom buttons or hide to look cleaner
      attributionControl: false, // Added below without the Leaflet prefix
    }).setView(options.center, options.zoom);

    // Map data licenses require visible attribution
    L.control.attribution({ prefix: false }).addTo(this.map);
    L.tileLayer(TILES.url, { maxZoom: 19, attribution: TILES.attribution }).addTo(this.map);

    if (MAPTILER_KEY) {
      // The MapTiler logo is required on the free plan
      const logo = new L.Control({ position: 'bottomleft' });
      logo.onAdd = () => {
        const link = L.DomUtil.create('a');
        link.href = 'https://www.maptiler.com';
        link.target = '_blank';
        link.rel = 'noopener';
        link.innerHTML = '<img src="https://api.maptiler.com/resources/logo.svg" alt="MapTiler" width="80" />';
        return link;
      };
      logo.addTo(this.map);
    }

    // Bind map movement listeners
    this.map.on('moveend', () => {
      this.triggerViewportChange();
    });

    this.map.on('zoomend', () => {
      this.triggerViewportChange();
    });

    // Trigger initial bounds load
    this.triggerViewportChange();
  }

  setCenter(lat: number, lng: number): void {
    if (this.map) {
      this.map.setView([lat, lng], this.map.getZoom());
    }
  }

  updateCurrentUserMarker(lat: number, lng: number): void {
    if (!this.map) return;

    const currentCoords: L.LatLngExpression = [lat, lng];

    const pulseIcon = L.divIcon({
      className: 'current-user-marker-container',
      html: `
        <div class="relative flex items-center justify-center">
          <div class="absolute w-8 h-8 rounded-full bg-tg-link opacity-40 animate-ping"></div>
          <div class="relative w-4 h-4 rounded-full bg-tg-link border-2 border-tg-bg shadow-md"></div>
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });

    if (this.currentUserMarker) {
      this.currentUserMarker.setLatLng(currentCoords);
    } else {
      this.currentUserMarker = L.marker(currentCoords, { icon: pulseIcon }).addTo(this.map);
    }
  }

  updateUserMarkers(users: DiscoveryUser[]): void {
    if (!this.map) return;

    const newMarkerIds = new Set(users.map((u) => u.id));

    // Remove markers that are no longer in discovery list
    for (const [userId, marker] of this.markersMap.entries()) {
      if (!newMarkerIds.has(userId)) {
        marker.remove();
        this.markersMap.delete(userId);
      }
    }

    // Add or update markers
    users.forEach((user) => {
      const coords: L.LatLngExpression = [user.latitude, user.longitude];
      
      const avatarMarkup = user.avatarUrl
        ? `<img src="${user.avatarUrl}" class="w-full h-full object-cover rounded-full border border-tg-bg shadow-sm" />`
        : `<div class="w-full h-full flex items-center justify-center bg-tg-secondary-bg text-tg-accent font-bold text-xs rounded-full border border-tg-bg shadow-sm">${user.displayName[0]}</div>`;

      // Custom marker icon with avatar bubble
      const userIcon = L.divIcon({
        className: 'user-map-avatar-container',
        html: `
          <div class="relative flex flex-col items-center">
            <div class="w-9 h-9 rounded-full bg-tg-bg p-0.5 border border-tg-link/50 shadow-md active:scale-95 transition-transform duration-100 ease-out">
              ${avatarMarkup}
            </div>
            <!-- Pin triangle arrow -->
            <div class="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[5px] border-t-tg-bg -mt-0.5 filter drop-shadow"></div>
          </div>
        `,
        iconSize: [36, 40],
        iconAnchor: [18, 40],
      });

      let marker = this.markersMap.get(user.id);
      if (marker) {
        marker.setLatLng(coords);
      } else {
        marker = L.marker(coords, { icon: userIcon }).addTo(this.map!);
        marker.on('click', () => {
          if (this.options?.onMarkerClick) {
            this.options.onMarkerClick(user);
          }
        });
        this.markersMap.set(user.id, marker);
      }
    });
  }

  destroy(): void {
    if (this.map) {
      this.map.off();
      this.map.remove();
      this.map = null;
    }
    this.currentUserMarker = null;
    this.markersMap.clear();
  }

  private triggerViewportChange(): void {
    if (!this.map || !this.options?.onViewportChange) return;

    const bounds = this.map.getBounds();
    const viewportBounds: ViewportBounds = {
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth(),
    };

    this.options.onViewportChange(viewportBounds);
  }
}
