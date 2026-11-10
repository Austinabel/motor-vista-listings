import { supabase } from "@/integrations/supabase/client";
import type { SellerTrust } from "@/lib/trust";

/** Trust records for up to 50 sellers in one call; sellers without an account are left out. */
export const getSellerTrust = async (sellerIds: string[]): Promise<SellerTrust[]> => {
  const ids = [...new Set(sellerIds)].slice(0, 50);
  if (ids.length === 0) return [];
  const { data, error } = await supabase.rpc("get_seller_trust", { _seller_ids: ids });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    sellerId: row.seller_id,
    memberSince: row.member_since,
    verifiedDealer: row.verified_dealer,
    phoneVerified: row.phone_verified,
    enquiries: row.enquiries,
    repliedWithinDay: row.replied_within_day,
    medianReplyMinutes: row.median_reply_minutes,
    confirmedSales: row.confirmed_sales,
    cyclesSealed: row.cycles_sealed,
    cleanCycles: row.clean_cycles,
    upheldReports: row.upheld_reports,
  }));
};
