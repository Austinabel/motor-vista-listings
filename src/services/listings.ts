import { sortListingImages } from "@/lib/media";
import { supabase } from "@/integrations/supabase/client";
import { parseMileage } from "@/lib/format";
import { LISTING_LIFECYCLE } from "@/config/features";
import {
  CONDITION_VARIANTS,
  matchesTextCriteria,
  matchesVehicleType,
  relevanceScore,
  type SearchCriteria,
} from "@/lib/vehicleSearch";

// Motorcars automotive domain: vehicle listings.
// Backed by Supabase today. Listings stay a Motorcars-owned model when Moatwave is connected.

export interface ListingSummary {
  id: string;
  make: string;
  model: string;
  year: number;
  price: number;
  condition: string | null;
  location: string | null;
  mileage: number | null;
  transmission: string | null;
  createdAt: string;
  isFeatured: boolean;
  imageUrl: string | null;
  /** Seller's availability claim; null until the listing-lifecycle migration is live. */
  availabilityStatus: AvailabilityStatus | null;
  availabilityConfirmedAt: string | null;
}

export type AvailabilityStatus = "available" | "reserved" | "sold" | "unavailable";

// Columns that exist only after the listing-lifecycle migration
const LIFECYCLE_COLUMNS = LISTING_LIFECYCLE ? ", availability_status, availability_confirmed_at" : "";

const SUMMARY_COLUMNS =
  `id, make, model, year, price, condition, location, mileage, transmission, created_at, is_featured${LIFECYCLE_COLUMNS}, car_listing_images(image_url, is_primary)`;

/** Listings buyers may see: approved and, once availability exists, not sold or withdrawn. */
const publicListings = (columns: string) => {
  const query = supabase.from("car_listings").select(columns).eq("status", "active");
  return LISTING_LIFECYCLE ? query.in("availability_status", ["available", "reserved"]) : query;
};

type ListingRow = {
  id: string;
  make: string;
  model: string;
  year: number;
  price: number;
  condition: string | null;
  location: string | null;
  mileage: string | null;
  transmission: string | null;
  created_at: string;
  is_featured: boolean | null;
  availability_status?: AvailabilityStatus;
  availability_confirmed_at?: string | null;
  car_listing_images: { image_url: string; is_primary: boolean | null }[] | null;
};

const toSummary = (row: ListingRow): ListingSummary => {
  const images = row.car_listing_images ?? [];
  const primary = images.find((image) => image.is_primary) ?? images[0];

  return {
    id: row.id,
    make: row.make,
    model: row.model,
    year: row.year,
    price: Number(row.price),
    condition: row.condition,
    location: row.location,
    mileage: parseMileage(row.mileage),
    transmission: row.transmission,
    createdAt: row.created_at,
    isFeatured: Boolean(row.is_featured),
    imageUrl: primary?.image_url ?? null,
    availabilityStatus: row.availability_status ?? null,
    availabilityConfirmedAt: row.availability_confirmed_at ?? null,
  };
};

/** Admin-featured active listings whose featured period has not ended. */
export async function fetchFeaturedListings(limit = 8): Promise<ListingSummary[]> {
  const { data, error } = await publicListings(SUMMARY_COLUMNS)
    .eq("is_featured", true)
    .or(`featured_until.is.null,featured_until.gt.${new Date().toISOString()}`)
    .order("is_top_listing", { ascending: false })
    .order("is_boosted", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return ((data ?? []) as unknown as ListingRow[]).map(toSummary);
}

/** Most recently created active listings. */
export async function fetchRecentListings(limit = 8): Promise<ListingSummary[]> {
  const { data, error } = await publicListings(SUMMARY_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return ((data ?? []) as unknown as ListingRow[]).map(toSummary);
}

/**
 * Listings by id as this visitor may see them, keyed by id. Ids missing from the result were
 * removed, rejected or taken down (database policies hide them).
 */
export async function fetchListingsByIds(ids: string[]): Promise<Map<string, ListingSummary>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from("car_listings")
    .select(SUMMARY_COLUMNS)
    .eq("status", "active")
    .in("id", ids);
  if (error) throw error;
  return new Map(((data ?? []) as unknown as ListingRow[]).map((row) => [row.id, toSummary(row)]));
}

/** A seller's active listings, newest first. */
export async function fetchSellerListings(sellerId: string): Promise<ListingSummary[]> {
  const { data, error } = await publicListings(SUMMARY_COLUMNS)
    .eq("user_id", sellerId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return ((data ?? []) as unknown as ListingRow[]).map(toSummary);
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/** Upper bound on rows fetched per search; text matching then runs on these rows. */
export const SEARCH_LIMIT = 1000;

const SEARCH_COLUMNS = `${SUMMARY_COLUMNS}, description, fuel_type`;

type SearchRow = ListingRow & { description: string | null; fuel_type: string | null };

export interface SearchResult {
  listings: ListingSummary[];
  /** True when the database returned SEARCH_LIMIT rows, so some matches may be missing. */
  truncated: boolean;
}

const toNumber = (value: string) => {
  const parsed = Number(value.replace(/[^\d.]/g, ""));
  return value && Number.isFinite(parsed) ? parsed : null;
};

/**
 * Price, year, condition, fuel and transmission are filtered in the database.
 * Make, model, free text, location and vehicle type are matched afterwards, because
 * those fields are free text with inconsistent spellings.
 */
export async function searchListings(criteria: SearchCriteria): Promise<SearchResult> {
  let query = publicListings(SEARCH_COLUMNS);

  const minPrice = toNumber(criteria.minPrice);
  const maxPrice = toNumber(criteria.maxPrice);
  const yearFrom = toNumber(criteria.yearFrom);
  const yearTo = toNumber(criteria.yearTo);
  if (minPrice !== null) query = query.gte("price", minPrice);
  if (maxPrice !== null) query = query.lte("price", maxPrice);
  if (yearFrom !== null) query = query.gte("year", yearFrom);
  if (yearTo !== null) query = query.lte("year", yearTo);
  if (criteria.condition) query = query.in("condition", CONDITION_VARIANTS[criteria.condition] ?? [criteria.condition]);
  // ilike without wildcards is a case-insensitive exact match
  if (criteria.fuel) query = query.ilike("fuel_type", criteria.fuel);
  if (criteria.transmission) query = query.ilike("transmission", criteria.transmission);

  if (criteria.sort === "price_asc" || criteria.sort === "price_desc") {
    query = query.order("price", { ascending: criteria.sort === "price_asc" });
  }
  query = query.order("created_at", { ascending: false }).limit(SEARCH_LIMIT);

  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []) as unknown as SearchRow[];
  let matches = rows.filter((row) => matchesTextCriteria(row, criteria));
  if (criteria.sort === "relevance" && criteria.search) {
    // Array.prototype.sort is stable, so equal scores keep newest-first order
    matches = [...matches].sort((a, b) => relevanceScore(b, criteria.search) - relevanceScore(a, criteria.search));
  }

  return { listings: matches.map(toSummary), truncated: rows.length === SEARCH_LIMIT };
}

// ---------------------------------------------------------------------------
// Homepage
// ---------------------------------------------------------------------------

/** Price ceiling for the homepage budget collection, in naira. */
export const HOMEPAGE_BUDGET = 10_000_000;

/** Newest active listings the homepage collections are drawn from. */
const HOMEPAGE_POOL = 200;

export interface HomepageListings {
  featured: ListingSummary[];
  justListed: ListingSummary[];
  foreignUsed: ListingSummary[];
  nigerianUsed: ListingSummary[];
  underBudget: ListingSummary[];
  suvs: ListingSummary[];
}

const hasCondition = (row: SearchRow, condition: keyof typeof CONDITION_VARIANTS) =>
  CONDITION_VARIANTS[condition].some((variant) => variant.toLowerCase() === row.condition?.toLowerCase());

/**
 * Every homepage vehicle section from two queries. Sections are filled in page order and a
 * listing appears in only one of them; a collection with fewer than three cars left is empty.
 */
export async function fetchHomepageListings(): Promise<HomepageListings> {
  const [featured, pool] = await Promise.all([
    fetchFeaturedListings(8),
    publicListings(SEARCH_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(HOMEPAGE_POOL),
  ]);
  if (pool.error) throw pool.error;

  const rows = (pool.data ?? []) as unknown as SearchRow[];
  const shown = new Set(featured.map((listing) => listing.id));

  const take = (matches: (row: SearchRow) => boolean, count: number, minimum: number) => {
    const picked = rows.filter((row) => !shown.has(row.id) && matches(row)).slice(0, count);
    if (picked.length < minimum) return [];
    picked.forEach((row) => shown.add(row.id));
    return picked.map(toSummary);
  };

  return {
    featured,
    justListed: take(() => true, 9, 1),
    foreignUsed: take((row) => hasCondition(row, "foreign_used"), 4, 3),
    nigerianUsed: take((row) => hasCondition(row, "local_used"), 4, 3),
    underBudget: take((row) => Number(row.price) <= HOMEPAGE_BUDGET, 4, 3),
    suvs: take((row) => matchesVehicleType(row, "suv"), 4, 3),
  };
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

export interface ListingImage {
  id: string;
  url: string;
}

export interface ListingDetail {
  id: string;
  userId: string;
  make: string;
  model: string;
  year: number;
  price: number;
  condition: string | null;
  location: string | null;
  mileage: number | null;
  transmission: string | null;
  fuelType: string | null;
  color: string | null;
  description: string | null;
  features: string[];
  status: string;
  isFeatured: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  availabilityStatus: AvailabilityStatus | null;
  availabilityConfirmedAt: string | null;
  images: ListingImage[];
  /** The seller's walk-around video, if any */
  video: ListingVideo | null;
}

export interface ListingVideo {
  url: string;
  posterUrl: string | null;
  seconds: number | null;
}

type DetailRow = {
  id: string;
  user_id: string;
  make: string;
  model: string;
  year: number;
  price: number;
  condition: string | null;
  location: string | null;
  mileage: string | null;
  transmission: string | null;
  fuel_type: string | null;
  color: string | null;
  description: string | null;
  features: string[] | null;
  status: string;
  is_featured: boolean | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
  availability_status?: AvailabilityStatus;
  availability_confirmed_at?: string | null;
  video_url?: string | null;
  video_poster_url?: string | null;
  video_seconds?: number | string | null;
  car_listing_images: { id: string; image_url: string; is_primary: boolean | null; position?: number | null }[] | null;
};

const DETAIL_COLUMNS = `id, user_id, make, model, year, price, condition, location, mileage, transmission, fuel_type, color, description, features, status, is_featured, created_at, updated_at, expires_at${LIFECYCLE_COLUMNS}`;
// Columns from the listing-media migration; until it is applied the page loads without them
const MEDIA_COLUMNS = ", video_url, video_poster_url, video_seconds, car_listing_images(id, image_url, is_primary, position)";
const PLAIN_IMAGES = ", car_listing_images(id, image_url, is_primary)";
const UNDEFINED_COLUMN = "42703";

/**
 * One listing with its photos, or null when it does not exist or is not visible to this
 * visitor (database policies hide listings that are not active, except from their owner).
 */
export async function fetchListingDetail(id: string): Promise<ListingDetail | null> {
  const load = (extra: string) => supabase.from("car_listings").select(DETAIL_COLUMNS + extra).eq("id", id).maybeSingle();
  let { data, error } = await load(MEDIA_COLUMNS);
  if (error?.code === UNDEFINED_COLUMN) ({ data, error } = await load(PLAIN_IMAGES));

  if (error) throw error;
  if (!data) return null;

  const row = data as unknown as DetailRow;
  const images = sortListingImages(row.car_listing_images ?? []);

  return {
    id: row.id,
    userId: row.user_id,
    make: row.make,
    model: row.model,
    year: row.year,
    price: Number(row.price),
    condition: row.condition,
    location: row.location,
    mileage: parseMileage(row.mileage),
    transmission: row.transmission,
    fuelType: row.fuel_type,
    color: row.color,
    description: row.description?.trim() || null,
    features: (row.features ?? []).filter((feature) => feature?.trim()),
    status: row.status,
    isFeatured: Boolean(row.is_featured),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
    availabilityStatus: row.availability_status ?? null,
    availabilityConfirmedAt: row.availability_confirmed_at ?? null,
    images: images.map((image) => ({ id: image.id, url: image.image_url })),
    video: row.video_url
      ? { url: row.video_url, posterUrl: row.video_poster_url ?? null, seconds: row.video_seconds == null ? null : Number(row.video_seconds) }
      : null,
  };
}

/** Other active listings of the same make, then in a similar price range. Empty when none exist. */
export async function fetchSimilarListings(listing: ListingDetail, limit = 4): Promise<ListingSummary[]> {
  const sameMake = await publicListings(SUMMARY_COLUMNS)
    .neq("id", listing.id)
    .ilike("make", listing.make)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (sameMake.error) throw sameMake.error;

  const results = ((sameMake.data ?? []) as unknown as ListingRow[]).map(toSummary);
  if (results.length >= limit) return results;

  const similarPrice = await publicListings(SUMMARY_COLUMNS)
    .neq("id", listing.id)
    .gte("price", Math.round(listing.price * 0.7))
    .lte("price", Math.round(listing.price * 1.3))
    .order("created_at", { ascending: false })
    .limit(limit * 2);
  if (similarPrice.error) throw similarPrice.error;

  const seen = new Set(results.map((item) => item.id));
  for (const item of ((similarPrice.data ?? []) as unknown as ListingRow[]).map(toSummary)) {
    if (results.length >= limit) break;
    if (!seen.has(item.id)) results.push(item);
  }
  return results;
}
