export interface DiscoveryUser {
  id: number;
  username?: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string;
  latitude: number;
  longitude: number;
  locationVisibility: 'HIDDEN' | 'APPROXIMATE' | 'EXACT';
  recordedAt: string;
}

export interface ViewportBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface MapOptions {
  center: [number, number];
  zoom: number;
  onViewportChange?: (bounds: ViewportBounds) => void;
  onMarkerClick?: (user: DiscoveryUser) => void;
}

export interface MapProvider {
  initialize(container: HTMLDivElement, options: MapOptions): void;
  setCenter(lat: number, lng: number): void;
  updateUserMarkers(users: DiscoveryUser[]): void;
  updateCurrentUserMarker(lat: number, lng: number): void;
  destroy(): void;
}
