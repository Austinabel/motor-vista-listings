import { test } from "node:test";
import assert from "node:assert/strict";
import { replyTimeLabel, trustBadges, trustFacts, trustLevel, type SellerTrust } from "@/lib/trust";

const base: SellerTrust = {
  sellerId: "s",
  memberSince: "2026-11-01T00:00:00Z",
  verifiedDealer: false,
  phoneVerified: false,
  enquiries: 0,
  repliedWithinDay: 0,
  medianReplyMinutes: null,
  confirmedSales: 0,
  cyclesSealed: 0,
  cleanCycles: 0,
  upheldReports: 0,
};
const strong: SellerTrust = { ...base, verifiedDealer: true, enquiries: 10, repliedWithinDay: 9, medianReplyMinutes: 45, cyclesSealed: 4, cleanCycles: 3 };

test("a seller with no history is new", () => {
  assert.equal(trustLevel(base), "new");
  assert.equal(trustLevel({ ...base, enquiries: 4, repliedWithinDay: 4 }), "new");
});

test("an upheld report means caution, whatever else is true", () => {
  assert.equal(trustLevel({ ...strong, upheldReports: 1 }), "caution");
  assert.equal(trustLevel({ ...base, upheldReports: 1 }), "caution");
});

test("trusted needs identity, replies and either clean stock checks or confirmed sales", () => {
  assert.equal(trustLevel(strong), "trusted");
  assert.equal(trustLevel({ ...strong, verifiedDealer: false }), "building");
  assert.equal(trustLevel({ ...strong, verifiedDealer: false, phoneVerified: true }), "trusted");
  assert.equal(trustLevel({ ...strong, repliedWithinDay: 7 }), "building");
  assert.equal(trustLevel({ ...strong, cleanCycles: 2 }), "building");
  assert.equal(trustLevel({ ...strong, cleanCycles: 2, confirmedSales: 2 }), "trusted");
  assert.equal(trustLevel({ ...strong, cyclesSealed: null, cleanCycles: null, confirmedSales: 2 }), "trusted");
});

test("a seller with some history but not every rule is building a record", () => {
  assert.equal(trustLevel({ ...base, confirmedSales: 1 }), "building");
  assert.equal(trustLevel({ ...base, cyclesSealed: 1, cleanCycles: 1 }), "building");
});

test("reply times read naturally", () => {
  assert.equal(replyTimeLabel(20), "within an hour");
  assert.equal(replyTimeLabel(60), "within 1 hour");
  assert.equal(replyTimeLabel(150), "within 3 hours");
  assert.equal(replyTimeLabel(60 * 30), "within 1 day");
  assert.equal(replyTimeLabel(60 * 60), "within 3 days");
});

test("facts leave out what there isn't enough of", () => {
  assert.deepEqual(trustFacts(base), []);
  assert.deepEqual(trustFacts({ ...base, enquiries: 3, repliedWithinDay: 3, medianReplyMinutes: 10 }), []);
  assert.deepEqual(trustFacts({ ...strong, confirmedSales: 1, upheldReports: 2 }), [
    "Replied to 9 of 10 buyers within a day (last 90 days)",
    "Usually replies within an hour",
    "1 sale confirmed by buyers",
    "3 of 4 stock checks clean",
    "2 reports upheld by Motorcars in the last 12 months",
  ]);
});

test("badges show identity and how long they've been here", () => {
  const badges = trustBadges({ ...strong, phoneVerified: true });
  assert.equal(badges[0], "Verified dealer");
  assert.equal(badges[1], "Phone verified");
  assert.match(badges[2], /^On Motorcars since .*2026$/);
  assert.equal(trustBadges({ ...base, memberSince: null }).length, 0);
});
