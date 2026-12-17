// Auto services: the service types and the small rules shared by the directory, the sign-up form and
// the admin screen. The database (service_providers) checks the same slugs and phone format.

export const SERVICE_CATEGORIES = [
  { slug: "mechanics", label: "Mechanics", hint: "Servicing and repairs" },
  { slug: "auto-electricians", label: "Auto electricians", hint: "Wiring, batteries, starters" },
  { slug: "panel-beaters", label: "Panel beaters", hint: "Body and dent repair" },
  { slug: "painters", label: "Painters", hint: "Spraying and finishing" },
  { slug: "diagnostics", label: "Diagnostics", hint: "Computer fault checks" },
  { slug: "tyres-wheels", label: "Tyres and wheels", hint: "Fitting, alignment, balancing" },
  { slug: "ac-technicians", label: "AC technicians", hint: "Air-conditioning repair" },
  { slug: "vehicle-inspection", label: "Vehicle inspection", hint: "Pre-purchase checks" },
  { slug: "spare-parts", label: "Spare parts", hint: "Genuine and used parts" },
  { slug: "auto-glass", label: "Auto glass", hint: "Windscreens and windows" },
  { slug: "vehicle-transport", label: "Vehicle transport", hint: "Towing and delivery" },
] as const;

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number]["slug"];
export type ProviderKind = "business" | "individual";
export type ProviderStatus = "pending" | "approved" | "rejected" | "suspended";

export const MAX_PROVIDER_CATEGORIES = 5;
export const MAX_PROVIDER_PHOTOS = 8;
export const MAX_PROVIDER_BRANDS = 20;

export const isServiceCategory = (value: string | undefined | null): value is ServiceCategory =>
  SERVICE_CATEGORIES.some((category) => category.slug === value);

export const serviceLabel = (slug: string) => SERVICE_CATEGORIES.find((category) => category.slug === slug)?.label ?? slug;

/**
 * A Nigerian mobile number in the form the database stores, "08031234567".
 * Accepts spaces, dashes and +234 / 234. Returns null for anything else.
 */
export const normaliseNigerianPhone = (input: string): string | null => {
  const digits = input.replace(/[\s\-().]/g, "").replace(/^\+/, "");
  const local = /^234\d{10}$/.test(digits) ? `0${digits.slice(3)}` : digits;
  return /^0[789][01]\d{8}$/.test(local) ? local : null;
};

/** CAC numbers look like "RC 123456", "BN 1234567" or "IT 12345". */
export const isCacNumber = (value: string) => /^(RC|BN|IT)?[ -]?\d{4,9}$/i.test(value.trim());

/** "Ikeja, Lagos" */
export const providerPlace = (provider: { area: string; state: string }) =>
  provider.state && provider.area ? `${provider.area}, ${provider.state === "FCT" ? "Abuja" : provider.state}` : provider.area || provider.state;

/** Comma-separated brands from a text box: trimmed, de-duplicated, capped. */
export const parseBrands = (text: string) => {
  const seen = new Set<string>();
  return text
    .split(",")
    .map((brand) => brand.trim().replace(/\s+/g, " "))
    .filter((brand) => brand && brand.length <= 40 && !seen.has(brand.toLowerCase()) && seen.add(brand.toLowerCase()))
    .slice(0, MAX_PROVIDER_BRANDS);
};

export const PROVIDER_STATUS_TEXT: Record<ProviderStatus, string> = {
  pending: "Waiting for review. Our team checks every provider before they appear in the directory, usually within 2 working days.",
  approved: "Listed. Customers can find you in the auto services directory.",
  rejected: "Not approved yet. See the note from our team, update your details and save to be reviewed again.",
  suspended: "Suspended. Your listing is hidden. Contact Motorcars support to talk about it.",
};
