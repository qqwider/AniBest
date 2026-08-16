/**
 * API Response Types for AniBest
 */

// Basic Release interface
export interface Release {
  id: number;
  alias: string;
  names: {
    ru: string;
    en: string;
    alternative: string | null;
  };
  year: number | null;
  poster: string;
  type: string | null;
  typeValue: string | null;
  season: string | null;
  status: string;
  ageRating: string | null;
  genres: string[];
  latestEpisode: number | null;
}

// Extended release with episodes
export interface ReleaseDetail extends Release {
  description: string;
  episodes: Episode[];
}

// Episode interface
export interface Episode {
  id: string;
  ordinal: number;
  name: string | null;
  preview: string;
  duration: number;
  opening: { start: number; end: number } | null;
  ending: { start: number; end: number } | null;
  qualities: {
    fhd?: string;
    hd?: string;
    sd?: string;
  };
}

// API Error response
export interface ApiError {
  error: string;
  message?: string;
  code?: string;
}

// Search result (array of releases)
export type SearchResult = Release[];

// Catalog result (array of releases)
export type CatalogResult = Release[];

// Updates result (array of releases)
export type UpdatesResult = Release[];

// Pagination info
export interface PaginationInfo {
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

// Paginated response
export interface PaginatedResponse<T> {
  data: T;
  pagination: PaginationInfo;
}

// Health check response
export interface HealthCheckResponse {
  status: 'ok' | 'degraded' | 'error';
  timestamp: string;
  version: string;
  uptime: number;
  services: {
    api: 'up' | 'down';
    cache: 'up' | 'down';
  };
}

// Rate limit info
export interface RateLimitInfo {
  limit: number;
  remaining: number;
  reset: number; // Unix timestamp
}
