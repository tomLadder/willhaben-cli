// Authentication types
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix timestamp
  refreshExpiresAt?: number; // Unix timestamp; absent for sessions from older versions
}

// Application token for API access (valid 30 days)
export interface ApplicationToken {
  value: string;
  expiresAt: number; // Unix timestamp
}

export interface UserInfo {
  id: string;
  email: string;
  name?: string;
}

// Config types
export interface Account {
  user: UserInfo;
  auth: AuthTokens;
}

export interface AccountSummary {
  user: UserInfo;
  active: boolean;
}

// What a login did: log an account in, or switch to a logged-in one
export type LoginAction = "login" | "switch";

export interface Config {
  // Logged-in accounts by willhaben user id; commands use the active one
  accounts?: Record<string, Account>;
  activeAccountId?: string;
  applicationToken?: ApplicationToken;
  settings: {
    defaultCategory?: string;
    outputFormat: "pretty" | "json";
  };
}

// Listing types
export interface ListingImage {
  url: string;
  id?: string;
}

export interface ListingAttribute {
  name: string;
  values: string[];
}

export interface Listing {
  id: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  category: string;
  categoryId: number;
  status:
    | "draft"
    | "pending"
    | "active"
    | "expired"
    | "rejected"
    | "sold"
    | "inactive"
    | "deleted";
  images: ListingImage[];
  attributes: ListingAttribute[];
  location?: {
    address?: string;
    zipCode?: string;
    city?: string;
  };
  contactInfo?: {
    name?: string;
    phone?: string;
  };
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
}

export interface ListingTemplate {
  title: string;
  description: string;
  price: number;
  currency?: string;
  // Category path codes, e.g., ["BOOKSFILMANDMUSIC", "NON_FICTION_BOOKS"]
  categoryPath: string[];
  // Location settings
  postCode: string;
  // District name, e.g., "Jakomini". Optional if the postcode has a single location.
  location?: string;
  // District ID, e.g., 117458 for Jakomini/Graz. Resolved from postCode + location if omitted.
  locationId?: number;
  street?: string; // Street address (any text)
  // Optional attributes
  condition?: "neu" | "gebraucht" | "defekt";
  delivery?: ("PICKUP" | "Versand")[];
  images?: string[]; // Image file paths, relative to the template file
  // Legacy fields (kept for compatibility)
  categoryId?: number;
  attributes?: Record<string, string | string[]>;
  contactInfo?: {
    name?: string;
    phone?: string;
  };
  // Skip client-side validation
  skipValidation?: boolean;
}

// Local listings cache
export interface ListingsCache {
  // Account the listings belong to; a cache of another account reads as empty
  accountId?: string;
  listings: Listing[];
  lastUpdated: string;
}

// API response types
export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: ApiError;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: UserInfo;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface RefreshTokenResponse {
  accessToken: string;
  expiresIn: number;
}

export interface ListingsResponse {
  listings: Listing[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateListingRequest {
  title: string;
  description: string;
  price: number;
  currency: string;
  categoryId: number;
  attributes?: ListingAttribute[];
  location?: Listing["location"];
  contactInfo?: Listing["contactInfo"];
}

export interface UpdateListingRequest {
  title?: string;
  description?: string;
  price?: number;
  attributes?: ListingAttribute[];
  location?: Listing["location"];
  contactInfo?: Listing["contactInfo"];
}

// Category types (re-exported from api/categories.ts for convenience)
export type {
  CategoryNode,
  AttributeReference,
  CategoryTreeResponse,
  ValidationResult,
  ValidationError,
} from "../api/categories.js";
