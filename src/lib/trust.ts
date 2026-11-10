// Seller trust record: the facts the database counts (get_seller_trust) and the published rules that
// turn them into a level. Nothing is weighed in secret; every rule is here and on the page.

export interface SellerTrust {
  sellerId: string;
  memberSince: string | null;
  verifiedDealer: boolean;
  /** null while MID is off */
  phoneVerified: boolean | null;
  /** Buyer enquiries in the last 90 days, at least a day old */
  enquiries: number;
  repliedWithinDay: number;
  medianReplyMinutes: number | null;
  confirmedSales: number;
  /** null while Conscience is off */
  cyclesSealed: number | null;
  cleanCycles: number | null;
  /** Availability lies upheld by an admin in the last 12 months */
  upheldReports: number;
}

export type TrustLevel = "trusted" | "building" | "new" | "caution";

/** Enquiries needed before reply figures mean anything */
export const MIN_ENQUIRIES = 5;

export const TRUST_RULES: Record<TrustLevel, string> = {
  trusted:
    "Verified dealer or verified phone, replied to at least 8 in 10 buyers within a day (from 5 or more enquiries), and either 2 or more clean stock checks out of 3 in 4, or 2 or more sales confirmed by buyers. No upheld reports.",
  building: "Has some history on Motorcars but doesn't meet every Trusted seller rule yet.",
  new: `Fewer than ${MIN_ENQUIRIES} recent enquiries, no sealed stock checks and no confirmed sales yet.`,
  caution: "Motorcars upheld a report against this seller in the last 12 months, for example a car shown as available that was already sold.",
};

export const TRUST_LABELS: Record<TrustLevel, string> = {
  trusted: "Trusted seller",
  building: "Building a record",
  new: "New seller",
  caution: "Caution",
};

const replyRate = (trust: SellerTrust) => (trust.enquiries > 0 ? trust.repliedWithinDay / trust.enquiries : 0);

export const trustLevel = (trust: SellerTrust): TrustLevel => {
  if (trust.upheldReports > 0) return "caution";

  const sealed = trust.cyclesSealed ?? 0;
  const enoughEnquiries = trust.enquiries >= MIN_ENQUIRIES;
  if (!enoughEnquiries && sealed === 0 && trust.confirmedSales === 0) return "new";

  const identified = trust.verifiedDealer || trust.phoneVerified === true;
  const replies = enoughEnquiries && replyRate(trust) >= 0.8;
  const cleanStock = sealed >= 2 && (trust.cleanCycles ?? 0) / sealed >= 0.75;
  const sales = trust.confirmedSales >= 2;
  return identified && replies && (cleanStock || sales) ? "trusted" : "building";
};

export const replyTimeLabel = (minutes: number) => {
  if (minutes < 60) return "within an hour";
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `within ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `within ${days} day${days === 1 ? "" : "s"}`;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The facts behind the level, one line each, leaving out what there isn't enough of to say. */
export const trustFacts = (trust: SellerTrust): string[] => {
  const facts: string[] = [];
  if (trust.enquiries >= MIN_ENQUIRIES) {
    facts.push(`Replied to ${trust.repliedWithinDay} of ${trust.enquiries} buyers within a day (last 90 days)`);
    if (trust.medianReplyMinutes !== null) facts.push(`Usually replies ${replyTimeLabel(trust.medianReplyMinutes)}`);
  }
  if (trust.confirmedSales > 0) facts.push(`${plural(trust.confirmedSales, "sale", "sales")} confirmed by buyers`);
  if (trust.cyclesSealed) facts.push(`${trust.cleanCycles ?? 0} of ${plural(trust.cyclesSealed, "stock check", "stock checks")} clean`);
  if (trust.upheldReports > 0) facts.push(`${plural(trust.upheldReports, "report", "reports")} upheld by Motorcars in the last 12 months`);
  return facts;
};

/** Identity badges: verified dealer, verified phone, and how long they've been on Motorcars. */
export const trustBadges = (trust: SellerTrust): string[] => {
  const badges: string[] = [];
  if (trust.verifiedDealer) badges.push("Verified dealer");
  if (trust.phoneVerified) badges.push("Phone verified");
  if (trust.memberSince) {
    badges.push(`On Motorcars since ${new Date(trust.memberSince).toLocaleDateString("en-NG", { month: "short", year: "numeric" })}`);
  }
  return badges;
};
