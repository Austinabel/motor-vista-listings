import { supabase } from "@/integrations/supabase/client";
import type { ProviderKind, ProviderStatus } from "@/lib/services";

// Auto-service providers. The public reads approved providers through database functions that leave
// out CAC numbers, documents and admin notes; providers read and edit their own record; admins all.

const PHOTOS = "service-provider-photos";
const DOCUMENTS = "service-provider-documents";

/** The directory's database isn't set up yet (the migration hasn't been run). */
export class ServicesNotReadyError extends Error {
  constructor() {
    super("The auto services directory isn't switched on yet.");
  }
}

const NOT_READY = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);
const check = (error: { code?: string; message: string } | null) => {
  if (!error) return;
  if (error.code && NOT_READY.has(error.code)) throw new ServicesNotReadyError();
  throw new Error(error.message);
};

export interface ProviderSummary {
  id: string;
  kind: ProviderKind;
  name: string;
  categories: string[];
  state: string;
  area: string;
  description: string | null;
  mobileService: boolean;
  emergency: boolean;
  verifiedBusiness: boolean;
  yearsExperience: number | null;
  photoUrl: string | null;
  joinedAt: string;
}

export interface ProviderProfile extends Omit<ProviderSummary, "photoUrl"> {
  address: string | null;
  landmark: string | null;
  phone: string;
  whatsapp: string | null;
  brands: string[];
  openingHours: string | null;
  photoUrls: string[];
}

/** The fields a provider fills in. */
export interface ProviderDetails {
  kind: ProviderKind;
  name: string;
  categories: string[];
  description: string | null;
  state: string;
  area: string;
  address: string | null;
  landmark: string | null;
  phone: string;
  whatsapp: string | null;
  brands: string[];
  openingHours: string | null;
  yearsExperience: number | null;
  mobileService: boolean;
  emergency: boolean;
  photoUrls: string[];
  cacNumber: string | null;
  documentPath: string | null;
}

/** A provider's own record, or an admin's view of any record. */
export interface ProviderRecord extends ProviderDetails {
  id: string;
  userId: string;
  status: ProviderStatus;
  verifiedBusiness: boolean;
  adminNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

type Row = {
  id: string; user_id: string; kind: string; name: string; categories: string[]; description: string | null;
  state: string; area: string; address: string | null; landmark: string | null; phone: string; whatsapp: string | null;
  brands: string[]; opening_hours: string | null; years_experience: number | null; mobile_service: boolean; emergency: boolean;
  photo_urls: string[]; cac_number: string | null; document_path: string | null; status: string; verified_business: boolean;
  admin_note: string | null; reviewed_at: string | null; created_at: string;
};

const fromRow = (row: Row): ProviderRecord => ({
  id: row.id,
  userId: row.user_id,
  kind: row.kind as ProviderKind,
  name: row.name,
  categories: row.categories,
  description: row.description,
  state: row.state,
  area: row.area,
  address: row.address,
  landmark: row.landmark,
  phone: row.phone,
  whatsapp: row.whatsapp,
  brands: row.brands ?? [],
  openingHours: row.opening_hours,
  yearsExperience: row.years_experience,
  mobileService: row.mobile_service,
  emergency: row.emergency,
  photoUrls: row.photo_urls ?? [],
  cacNumber: row.cac_number,
  documentPath: row.document_path,
  status: row.status as ProviderStatus,
  verifiedBusiness: row.verified_business,
  adminNote: row.admin_note,
  reviewedAt: row.reviewed_at,
  createdAt: row.created_at,
});

const toRow = (details: ProviderDetails) => ({
  kind: details.kind,
  name: details.name.trim(),
  categories: details.categories,
  description: details.description?.trim() || null,
  state: details.state,
  area: details.area.trim(),
  address: details.address?.trim() || null,
  landmark: details.landmark?.trim() || null,
  phone: details.phone,
  whatsapp: details.whatsapp || null,
  brands: details.brands,
  opening_hours: details.openingHours?.trim() || null,
  years_experience: details.yearsExperience,
  mobile_service: details.mobileService,
  emergency: details.emergency,
  photo_urls: details.photoUrls,
  // Only businesses carry CAC papers
  cac_number: details.kind === "business" ? details.cacNumber?.trim() || null : null,
  document_path: details.kind === "business" ? details.documentPath : null,
});

export async function listProviders(category?: string, state?: string): Promise<ProviderSummary[]> {
  const { data, error } = await supabase.rpc("get_public_service_providers", { _category: category || null, _state: state || null });
  check(error);
  return (data ?? []).map((row) => ({
    id: row.id,
    kind: row.kind as ProviderKind,
    name: row.name,
    categories: row.categories,
    state: row.state,
    area: row.area,
    description: row.description,
    mobileService: row.mobile_service,
    emergency: row.emergency,
    verifiedBusiness: row.verified_business,
    yearsExperience: row.years_experience,
    photoUrl: row.photo_url,
    joinedAt: row.joined_at,
  }));
}

export async function getProvider(id: string): Promise<ProviderProfile | null> {
  const { data, error } = await supabase.rpc("get_public_service_provider", { _id: id });
  check(error);
  const row = data?.[0];
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind as ProviderKind,
    name: row.name,
    categories: row.categories,
    description: row.description,
    state: row.state,
    area: row.area,
    address: row.address,
    landmark: row.landmark,
    phone: row.phone,
    whatsapp: row.whatsapp,
    brands: row.brands ?? [],
    openingHours: row.opening_hours,
    yearsExperience: row.years_experience,
    mobileService: row.mobile_service,
    emergency: row.emergency,
    photoUrls: row.photo_urls ?? [],
    verifiedBusiness: row.verified_business,
    joinedAt: row.joined_at,
  };
}

/** Approved providers per service type. */
export async function categoryCounts(): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc("get_service_category_counts");
  check(error);
  return Object.fromEntries((data ?? []).map((row) => [row.category, row.providers]));
}

export async function getMyProvider(userId: string): Promise<ProviderRecord | null> {
  const { data, error } = await supabase.from("service_providers").select("*").eq("user_id", userId).maybeSingle();
  check(error);
  return data ? fromRow(data as Row) : null;
}

/** Registers or updates the signed-in person's service business. */
export async function saveMyProvider(userId: string, details: ProviderDetails, existingId?: string): Promise<ProviderRecord> {
  const query = existingId
    ? supabase.from("service_providers").update(toRow(details)).eq("id", existingId).select("*").single()
    : supabase.from("service_providers").insert({ ...toRow(details), user_id: userId }).select("*").single();
  const { data, error } = await query;
  check(error);
  return fromRow(data as Row);
}

export async function uploadProviderPhoto(userId: string, photo: Blob): Promise<string> {
  const path = `${userId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(PHOTOS).upload(path, photo, { contentType: "image/jpeg" });
  check(error);
  return supabase.storage.from(PHOTOS).getPublicUrl(path).data.publicUrl;
}

/** Removes a photo file the provider no longer uses; failures are ignored (the file is just orphaned). */
export async function removeProviderPhoto(url: string) {
  const marker = `/object/public/${PHOTOS}/`;
  const index = url.indexOf(marker);
  if (index < 0) return;
  await supabase.storage.from(PHOTOS).remove([url.slice(index + marker.length)]);
}

export async function uploadProviderDocument(userId: string, file: File): Promise<string> {
  const extension = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : "jpg";
  const path = `${userId}/cac-${Date.now()}.${extension}`;
  const { error } = await supabase.storage.from(DOCUMENTS).upload(path, file, { contentType: file.type });
  check(error);
  return path;
}

export async function providerDocumentUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(DOCUMENTS).createSignedUrl(path, 600);
  if (error || !data) throw new Error(error?.message ?? "The document couldn't be opened");
  return data.signedUrl;
}

// Admin -----------------------------------------------------------------------

export async function adminListProviders(status: ProviderStatus): Promise<ProviderRecord[]> {
  const { data, error } = await supabase
    .from("service_providers")
    .select("*")
    .eq("status", status)
    .order("created_at", { ascending: status !== "pending" ? false : true });
  check(error);
  return (data ?? []).map((row) => fromRow(row as Row));
}

export async function adminReviewProvider(
  id: string,
  change: { status?: ProviderStatus; verifiedBusiness?: boolean; adminNote?: string | null },
) {
  const update: { status?: string; verified_business?: boolean; admin_note?: string | null } = {};
  if (change.status) update.status = change.status;
  if (change.verifiedBusiness !== undefined) update.verified_business = change.verifiedBusiness;
  if (change.adminNote !== undefined) update.admin_note = change.adminNote?.trim() || null;
  const { error } = await supabase.from("service_providers").update(update).eq("id", id);
  check(error);
}
