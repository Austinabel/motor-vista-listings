// Runs supabase/staging/bootstrap.sql on a throwaway Postgres, then the real flows as simulated
// signed-in users: feature switches, MID, Open Inventory, WaveChat, Conscience, Argus' limits, the test-data cleanup, and who is refused what.
// Touches no Supabase project. PGlite is not a project dependency, so to run this:
//   npm i --no-save @electric-sql/pglite@0.3.15
//   node scripts/build-staging-bootstrap.mjs
//   node supabase/verification/flows.mjs supabase/staging/bootstrap.sql
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { readFileSync } from "node:fs";

const db = new PGlite({ extensions: { pgcrypto, uuid_ossp } });
// Stand-ins for the parts of Supabase that plain Postgres lacks
await db.exec(`
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  DO $$ BEGIN
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END $$;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated, service_role;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, raw_user_meta_data jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
  CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz DEFAULT now());
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  CREATE PUBLICATION supabase_realtime;
`);
await db.exec(readFileSync(process.argv[2], "utf8"));
console.log("bootstrap ran");

let pass = 0, fail = 0;
const as = async (user, fn) => {
  await db.exec(user ? `SELECT set_config('request.jwt.sub','${user}',false); SET ROLE authenticated;` : `SELECT set_config('request.jwt.sub','',false); SET ROLE anon;`);
  try { return await fn(); } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.sub','',false);`); }
};
const q = async (sql, params) => (await db.query(sql, params)).rows;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name} ${cond ? "" : extra}`); };
const step = async (name, fn) => { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "::", e.message); } };
const refused = async (name, fn, re) => { try { await fn(); fail++; console.log("FAIL ", name, ":: was allowed"); } catch (e) { const good = !re || re.test(e.message); good ? pass++ : fail++; console.log(`${good ? "PASS" : "FAIL"}  ${name}${good ? "" : " :: " + e.message}`); } };

const seller = "11111111-1111-1111-1111-111111111111", buyer = "22222222-2222-2222-2222-222222222222", stranger = "33333333-3333-3333-3333-333333333333", admin = "44444444-4444-4444-4444-444444444444";
for (const [id, e] of [[seller, "s@x.ng"], [buyer, "b@x.ng"], [stranger, "t@x.ng"], [admin, "a@x.ng"]]) await db.query("INSERT INTO auth.users (id,email) VALUES ($1,$2)", [id, e]);
await db.exec(`INSERT INTO public.profiles (id, first_name, last_name, phone) VALUES
  ('${seller}','Sade','A','07038259694'),('${buyer}','Bala','B','08031234567'),('${stranger}','Tom','C','08051112222'),('${admin}','Ada','D',NULL)
  ON CONFLICT (id) DO UPDATE SET first_name=EXCLUDED.first_name, last_name=EXCLUDED.last_name, phone=EXCLUDED.phone;
  INSERT INTO public.user_roles (user_id, role) VALUES ('${admin}','admin') ON CONFLICT DO NOTHING;`);
console.log("users ready");

// Feature switches
await refused("moatwave mode is refused", () => as(admin, () => q("UPDATE platform_features SET mode='moatwave' WHERE feature='mid'")), /not connected/);
ok("an unknown feature counts as not built", (await q("SELECT public.motorcars_feature_built('nonsense') b"))[0].b === false);
await step("admin turns on all five features", () => as(admin, () => q("UPDATE platform_features SET mode='motorcars' WHERE feature IN ('mid','oio','wavechat','conscience','argus')")));
ok("non-admin can't change a feature", (await as(stranger, () => q("UPDATE platform_features SET mode='off' WHERE feature='mid' RETURNING feature"))).length === 0);

// MID
let mid;
await step("seller creates MID", async () => { mid = (await as(seller, () => q("SELECT public.issue_my_mid() m")))[0].m; });
ok("MID follows the PRD example", mid === "4969528307", mid);
await step("buyer creates MID", () => as(buyer, () => q("SELECT public.issue_my_mid()")));
const points = async (u) => Number((await q("SELECT coalesce(sum(points),0) p FROM mid_score_ledger WHERE user_id=$1", [u]))[0].p);
ok("MID awards registration + generated", (await points(seller)) === 14, await points(seller));
await step("issuing twice is harmless", () => as(seller, () => q("SELECT public.issue_my_mid()")));
ok("no double points", (await points(seller)) === 14);
await db.exec(`UPDATE public.profiles SET phone='07038259694' WHERE id='${stranger}'`);
await refused("same phone can't get a second MID", () => as(stranger, () => q("SELECT public.issue_my_mid()")), /One person, one MID/);
await db.exec(`UPDATE public.profiles SET phone='08051112222' WHERE id='${stranger}'`);
ok("hidden phone hides the MID from others", (await as(buyer, () => q("SELECT * FROM get_public_mid($1)", [seller])))[0].mid === null);
ok("the owner sees their own MID", (await as(seller, () => q("SELECT * FROM get_public_mid($1)", [seller])))[0].mid === mid);
await refused("users can't award themselves points", () => as(seller, () => q("SELECT public.award_mid_points($1,'clean_cycle','x')", [seller])));

// Listing + Open Inventory
let car;
await step("seller submits a listing", async () => {
  car = (await as(seller, () => q(`INSERT INTO car_listings (user_id, make, model, year, price, condition, location, listing_plan, listing_price, listing_duration, status, vin)
    VALUES ($1,'Toyota','Camry','2018',15000000,'foreign_used','Ikeja, Lagos','free',0,30,'pending_review','1hgcm82633a004352') RETURNING id, vin`, [seller])))[0];
});
ok("VIN is normalised", car?.vin === "1HGCM82633A004352", car?.vin);
await refused("seller can't approve their own listing", () => as(seller, () => q("UPDATE car_listings SET status='active' WHERE id=$1", [car.id])), /admin/);
await step("admin approves", () => as(admin, () => q("UPDATE car_listings SET status='active' WHERE id=$1", [car.id])));
await step("seller cuts the price", () => as(seller, () => q("UPDATE car_listings SET price=13500000 WHERE id=$1", [car.id])));
await step("seller confirms availability", () => as(seller, () => q("UPDATE car_listings SET availability_confirmed_at=now() WHERE id=$1", [car.id])));
await refused("VIN is locked", () => as(seller, () => q("UPDATE car_listings SET vin='2HGCM82633A004352' WHERE id=$1", [car.id])), /cannot be changed/);
await refused("second live listing with the same VIN", () => as(seller, () => q(`INSERT INTO car_listings (user_id, make, model, year, price, condition, location, listing_plan, listing_price, listing_duration, status, vin)
    VALUES ($1,'Toyota','Camry','2018',1,'foreign_used','Lagos','standard',0,30,'pending_payment','1HGCM82633A004352')`, [seller])));
const types = (await q("SELECT event_type FROM inventory_events WHERE listing_id=$1 ORDER BY id", [car.id])).map((r) => r.event_type);
ok("events recorded in order", ["submitted", "listed", "price_changed", "availability_confirmed"].every((t) => types.includes(t)), types.join());
await refused("history can't be changed", () => q("DELETE FROM inventory_events WHERE listing_id=$1", [car.id]), /cannot be changed/);
const pub = await as(buyer, () => q("SELECT * FROM get_listing_history($1)", [car.id]));
ok("buyers don't see price changes by default", !pub.some((r) => r.event_type === "price_changed") && pub.every((r) => !r.to_value?.price), JSON.stringify(pub));
ok("owner sees price changes", (await as(seller, () => q("SELECT * FROM get_listing_history($1)", [car.id]))).some((r) => r.event_type === "price_changed"));
await step("seller shows price history", () => as(seller, () => q("UPDATE profiles SET show_price_history=true WHERE id=$1", [seller])));
ok("buyers now see price changes", (await as(buyer, () => q("SELECT * FROM get_listing_history($1)", [car.id]))).some((r) => r.event_type === "price_changed"));
ok("sold count hidden from others", (await as(buyer, () => q("SELECT * FROM get_stand_inventory($1)", [seller])))[0].sold_recorded === null);

// WaveChat
const act = (u, c, a, p = {}) => as(u, () => q("SELECT public.wavechat_action($1,$2,$3::jsonb,$4) id", [c, a, JSON.stringify(p), crypto.randomUUID()]));
let conv;
await refused("can't open a chat about a car with the wrong seller", () => as(buyer, () => q("INSERT INTO conversations (listing_id,buyer_id,seller_id) VALUES ($1,$2,$3)", [car.id, buyer, stranger])), /not available/);
await step("buyer starts a chat", async () => { conv = (await as(buyer, () => q("SELECT public.start_wavechat($1) id", [car.id])))[0].id; });
await refused("seller can't chat with themselves", () => as(seller, () => q("SELECT public.start_wavechat($1)", [car.id])), /yourself/);
await refused("participants can't change a conversation's stage directly", () => as(buyer, () => q("UPDATE conversations SET stage='completed' WHERE id=$1", [conv])), /WaveChat actions/);
await refused("participants can't reassign a conversation", () => as(buyer, () => q("UPDATE conversations SET seller_id=$2 WHERE id=$1", [conv, stranger])), /WaveChat actions/);
await step("touching the timestamp still works", () => as(buyer, () => q("UPDATE conversations SET updated_at=now() WHERE id=$1", [conv])));
await step("buyer asks if available", () => act(buyer, conv, "ask_availability"));
await refused("seller can't use a buyer action", () => act(seller, conv, "ask_availability"), /Only the buyer/);
await refused("stranger can't act", () => act(stranger, conv, "ask_availability"), /not found/);
await step("seller confirms available", () => act(seller, conv, "confirm_available"));
const evt = crypto.randomUUID();
await step("same tap twice makes one message", async () => {
  await as(buyer, () => q("SELECT public.wavechat_action($1,'request_photos','{}'::jsonb,$2)", [conv, evt]));
  await as(buyer, () => q("SELECT public.wavechat_action($1,'request_photos','{}'::jsonb,$2)", [conv, evt]));
});
ok("idempotent", (await q("SELECT count(*)::int n FROM messages WHERE client_event_id=$1", [evt]))[0].n === 1);
await step("buyer books inspection", () => act(buyer, conv, "book_inspection", { proposed_at: new Date(Date.now() + 864e5).toISOString() }));
await step("seller confirms inspection", () => act(seller, conv, "confirm_inspection"));
await step("buyer offers", () => act(buyer, conv, "make_offer", { amount: 12000000 }));
const offer = (await q("SELECT id FROM messages WHERE conversation_id=$1 AND kind='offer'", [conv]))[0].id;
await step("seller declines", () => act(seller, conv, "decline_offer", { offer_id: offer }));
await refused("a declined offer can't be accepted", () => act(seller, conv, "accept_offer", { offer_id: offer }), /no longer open/);
const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
await step("seller quotes", () => act(seller, conv, "send_quote", { amount: 13000000, valid_until: tomorrow, includes: ["Original papers"], note: "Final" }));
const quote = (await q("SELECT id FROM messages WHERE conversation_id=$1 AND kind='quote'", [conv]))[0].id;
await step("buyer accepts quote", () => act(buyer, conv, "accept_quote", { quote_id: quote }));
ok("stage is agreed at the quoted price", (await q("SELECT stage, agreed_price FROM conversations WHERE id=$1", [conv]))[0].stage === "agreed");
await step("buyer promises", () => act(buyer, conv, "promise_payment", { amount: 3000000, due_date: tomorrow }));
const before = await points(buyer);
await step("seller records deposit", () => act(seller, conv, "record_payment", { amount: 3000000, payment_method: "bank_transfer", kind: "deposit" }));
ok("kept promise earns the buyer +2", (await points(buyer)) === before + 2, await points(buyer));
const dep = (await q("SELECT id FROM sale_receipts WHERE conversation_id=$1", [conv]))[0].id;
await step("buyer confirms deposit receipt", () => act(buyer, conv, "confirm_receipt", { receipt_id: dep }));
await refused("receipts can't be edited", () => q("UPDATE sale_receipts SET amount=1 WHERE id=$1", [dep]), /cannot be changed/);
await step("seller starts handover", () => act(seller, conv, "start_handover"));
const items = await q("SELECT item_key FROM handover_items WHERE conversation_id=$1", [conv]);
ok("foreign-used car includes customs papers", items.some((i) => i.item_key === "customs"), items.length);
await step("seller records final payment", () => act(seller, conv, "record_sale", { amount: 10000000, payment_method: "pos" }));
const after = (await q("SELECT availability_status FROM car_listings WHERE id=$1", [car.id]))[0];
ok("car is sold", after.availability_status === "sold");
ok("stage is paid", (await q("SELECT stage FROM conversations WHERE id=$1", [conv]))[0].stage === "paid");
await refused("no more offers once paid", () => act(buyer, conv, "make_offer", { amount: 1 }), /only handover/);
await step("both sides tick every item", async () => { for (const { item_key } of items) { await act(seller, conv, "confirm_handover_item", { item: item_key }); await act(buyer, conv, "confirm_handover_item", { item: item_key }); } });
ok("stage is completed", (await q("SELECT stage FROM conversations WHERE id=$1", [conv]))[0].stage === "completed");
ok("sold count is one for the seller", (await as(seller, () => q("SELECT * FROM get_stand_inventory($1)", [seller])))[0].sold_recorded === 1);

// Chat basics
let m;
await step("plain message with attachment", async () => { m = (await as(buyer, () => q(`INSERT INTO messages (conversation_id,sender_id,content,attachment_path,attachment_type,attachment_name,attachment_size) VALUES ($1,$2,'',$3,'image','a.jpg',100) RETURNING id`, [conv, buyer, `${conv}/x-a.jpg`])))[0].id; });
await refused("attachment outside the conversation folder", () => as(buyer, () => q(`INSERT INTO messages (conversation_id,sender_id,content,attachment_path,attachment_type,attachment_size) VALUES ($1,$2,'','other/x.jpg','image',100)`, [conv, buyer])), /not valid/);
await refused("can't fake a structured message", () => as(buyer, () => q(`INSERT INTO messages (conversation_id,sender_id,content,kind) VALUES ($1,$2,'x','receipt')`, [conv, buyer])), /WaveChat actions/);
await refused("can't edit the other person's message", () => as(seller, () => q("UPDATE messages SET content='hacked' WHERE id=$1", [m])), /cannot be changed/);
await step("seller marks read", () => as(seller, () => q("SELECT public.mark_conversation_read($1)", [conv])));
ok("message shows read", (await q("SELECT is_read, read_at FROM messages WHERE id=$1", [m]))[0].is_read === true);
await step("reaction", () => as(seller, () => q("INSERT INTO message_reactions (message_id,user_id,emoji) VALUES ($1,$2,'👍')", [m, seller])));
await refused("stranger can't react", () => as(stranger, () => q("INSERT INTO message_reactions (message_id,user_id,emoji) VALUES ($1,$2,'👍')", [m, stranger])));
await step("delete for everyone", () => as(buyer, () => q("SELECT public.delete_my_message($1)", [m])));
await refused("offers can't be deleted", () => as(buyer, () => q("SELECT public.delete_my_message($1)", [offer])), /cannot be deleted/);
ok("stranger sees no messages", (await as(stranger, () => q("SELECT id FROM messages WHERE conversation_id=$1", [conv]))).length === 0);
ok("stranger sees no receipts", (await as(stranger, () => q("SELECT id FROM sale_receipts WHERE conversation_id=$1", [conv]))).length === 0);
await step("presence and unread counts run", async () => { await as(buyer, () => q("SELECT public.touch_presence()")); await as(seller, () => q("SELECT public.get_chat_partner_last_seen($1), public.count_unread_messages()", [conv])); });

// Conscience: cycles are moved through time by shifting their dates back, as the owner
const newCar = async (make, vin) => {
  const row = (await as(seller, () => q(`INSERT INTO car_listings (user_id, make, model, year, price, condition, location, listing_plan, listing_price, listing_duration, status, vin)
    VALUES ($1,$2,'Test','2019',9000000,'foreign_used','Lagos','standard',0,30,'pending_review',$3) RETURNING id`, [seller, make, vin])))[0];
  await as(admin, () => q("UPDATE car_listings SET status='active' WHERE id=$1", [row.id]));
  return row.id;
};
const cycle = async () => (await q("SELECT * FROM conscience_cycles WHERE seller_id=$1 AND status<>'sealed'", [seller]))[0];
const lastSealed = async () => (await q("SELECT * FROM conscience_cycles WHERE seller_id=$1 AND status='sealed' ORDER BY cycle_number DESC LIMIT 1", [seller]))[0];
const shift = (id, sql) => q(`UPDATE conscience_cycles SET ${sql} WHERE id=$1`, [id]);
const toDay12 = async (c) => { await new Promise((r) => setTimeout(r, 30)); await shift(c.id, "observation_ends_at=now()-interval '10 milliseconds', reconcile_ends_at=now()-interval '10 milliseconds'"); };
const toDay14 = (c) => shift(c.id, "reconcile_ends_at=now()-interval '1 minute'");
const refresh = (u = seller) => as(u, () => q("SELECT public.refresh_my_conscience()"));
const findings = (id) => q("SELECT * FROM conscience_findings WHERE cycle_id=$1 ORDER BY kind", [id]);
const confirmCar = (id) => as(seller, () => q("UPDATE car_listings SET availability_confirmed_at=now() WHERE id=$1", [id]));

const carA = await newCar("Honda", "JH4KA7650MC000001");
const carB = await newCar("Kia", "KNAFK4A63E5000002");
await step("seller's first cycle starts", () => refresh());
const c1 = await cycle();
ok("first cycle is observing, 12 + 2 days", c1?.status === "observing" && Math.round((new Date(c1.reconcile_ends_at) - new Date(c1.starts_at)) / 864e5) === 14, JSON.stringify(c1));
await step("refreshing again changes nothing", () => refresh());
ok("still one open cycle", (await q("SELECT count(*)::int n FROM conscience_cycles WHERE seller_id=$1", [seller]))[0].n === 1);
ok("sellers can't edit their cycle directly", (await as(seller, () => q("UPDATE conscience_cycles SET status='sealed', outcome='clean' WHERE id=$1 RETURNING id", [c1.id]))).length === 0);
await refused("sellers can't write findings", () => as(seller, () => q("INSERT INTO conscience_findings (cycle_id,seller_id,listing_id,car_title,kind) VALUES ($1,$2,$3,'x','not_confirmed')", [c1.id, seller, carA])));
await refused("sellers can't run every cycle", () => as(seller, () => q("SELECT public.conscience_run()")), /Only admins/);
await refused("visitors can't run every cycle", () => as(null, () => q("SELECT public.conscience_run()")));
await refused("sellers can't call the internal step", () => as(seller, () => q("SELECT public.conscience_advance($1)", [seller])));
await refused("visitors can't refresh", () => as(null, () => q("SELECT public.refresh_my_conscience()")));

// Clean cycle: both cars were listed inside the window
await shift(c1.id, "starts_at=starts_at-interval '1 hour'");
await toDay12(c1);
await step("admin runs cycles at day 12", () => as(admin, () => q("SELECT public.conscience_run()")));
const c1b = (await q("SELECT * FROM conscience_cycles WHERE id=$1", [c1.id]))[0];
ok("cycle moves to reconciling", c1b.status === "reconciling", c1b.status);
ok("a late run still leaves 48 hours", new Date(c1b.reconcile_ends_at) - Date.now() > 47 * 36e5, c1b.reconcile_ends_at);
ok("cars listed in the window need no finding", (await findings(c1.id)).length === 0);
const before1 = await points(seller);
await toDay14(c1);
await step("clean cycle seals", () => refresh());
const s1 = await lastSealed();
ok("outcome is clean", s1?.outcome === "clean", s1?.outcome);
ok("clean cycle earns 6", (await points(seller)) - before1 === 6, (await points(seller)) - before1);
await step("refreshing after sealing is harmless", () => refresh());
ok("no double award", (await points(seller)) - before1 === 6);
const c2 = await cycle();
ok("next cycle starts at once", c2?.cycle_number === 2 && c2.status === "observing", JSON.stringify(c2));
await refused("sealed cycles can't be changed, even by the database owner", () => q("UPDATE conscience_cycles SET outcome='flagged' WHERE id=$1", [c1.id]), /cannot be changed/);
await refused("cycles can't be deleted", () => q("DELETE FROM conscience_cycles WHERE id=$1", [c1.id]), /cannot be deleted/);
ok("MID ring counts the sealed cycle", Number((await as(buyer, () => q("SELECT * FROM get_public_mid($1)", [seller])))[0].cycles_sealed) === 1);

// Second clean cycle in the same month earns the bonus
await step("seller confirms both cars", async () => { await confirmCar(carA); await confirmCar(carB); });
await toDay12(c2); await refresh();
ok("confirmed cars raise no finding", (await findings(c2.id)).length === 0);
const before2 = await points(seller);
await toDay14(c2); await refresh();
ok("two clean cycles in a month earn 6 + 8", (await points(seller)) - before2 === 14, (await points(seller)) - before2);

// Forgotten confirmations: first put right in time, then ignored
const c3 = await cycle();
await toDay12(c3); await refresh();
const f3 = await findings(c3.id);
ok("both unconfirmed cars are found", f3.length === 2 && f3.every((f) => f.kind === "not_confirmed" && f.status === "open"), JSON.stringify(f3));
ok("seller sees their own findings", (await as(seller, () => q("SELECT id FROM conscience_findings WHERE cycle_id=$1", [c3.id]))).length === 2);
ok("others can't see findings", (await as(buyer, () => q("SELECT id FROM conscience_findings WHERE cycle_id=$1", [c3.id]))).length === 0);
ok("seller is told", (await q("SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND title LIKE '%needs attention%'", [seller]))[0].n === 1);
await step("seller reconciles both cars in the window", async () => { await confirmCar(carA); await confirmCar(carB); });
await refresh();
ok("a fix shows straight away, before the window ends", (await findings(c3.id)).every((f) => f.status === "reconciled"));
ok("the cycle waits for its 48 hours", (await q("SELECT status FROM conscience_cycles WHERE id=$1", [c3.id]))[0].status === "reconciling");
const before3 = await points(seller);
await toDay14(c3); await refresh();
ok("reconciled in time is still clean", (await lastSealed()).outcome === "clean", (await lastSealed()).outcome);
ok("findings close as reconciled", (await findings(c3.id)).every((f) => f.status === "reconciled"));
ok("third clean cycle earns 6, month bonus only once", (await points(seller)) - before3 === 6, (await points(seller)) - before3);
await refused("sealed findings can't be changed", () => q("UPDATE conscience_findings SET status='open' WHERE cycle_id=$1", [c3.id]), /cannot be changed/);

const c4 = await cycle();
await toDay12(c4); await refresh();
const before4 = await points(seller);
await toDay14(c4); await refresh();
ok("ignored confirmations flag the cycle", (await lastSealed()).outcome === "flagged");
ok("two forgotten cars cost -6 once, not per car", (await points(seller)) - before4 === -6, (await points(seller)) - before4);

// Contradictions: said gone in chat, and took a deposit, with the cars still listed available
const conv2 = (await as(buyer, () => q("SELECT public.start_wavechat($1) id", [carA])))[0].id;
const conv3 = (await as(buyer, () => q("SELECT public.start_wavechat($1) id", [carB])))[0].id;
await step("seller says car A is gone in chat", () => act(seller, conv2, "reply_not_available"));
await step("seller takes a deposit on car B", () => act(seller, conv3, "record_payment", { amount: 500000, payment_method: "cash" }));
await step("seller confirms car B", () => confirmCar(carB));
const c5 = await cycle();
await toDay12(c5); await refresh();
const f5 = await findings(c5.id);
ok("chat contradiction is found", f5.some((f) => f.kind === "chat_says_unavailable" && f.listing_id === carA), JSON.stringify(f5.map((f) => f.kind)));
ok("a deposit isn't cleared by confirming", f5.some((f) => f.kind === "paid_still_available" && f.listing_id === carB), JSON.stringify(f5.map((f) => f.kind)));
await step("seller reserves car B", () => as(seller, () => q("UPDATE car_listings SET availability_status='reserved' WHERE id=$1", [carB])));
const before5 = await points(seller);
await toDay14(c5); await refresh();
const f5b = await findings(c5.id);
ok("reserved car is reconciled", f5b.find((f) => f.kind === "paid_still_available")?.status === "reconciled");
ok("chat contradiction stays unreconciled", f5b.find((f) => f.kind === "chat_says_unavailable")?.status === "unreconciled");
ok("the contradiction costs -6, and car A's missed confirmation -6 more", Math.round((await points(seller)) - before5) === -12, (await points(seller)) - before5);
ok("cycle is flagged", (await lastSealed()).outcome === "flagged");

// An upheld report
const report = async (reason) => (await as(buyer, () => q("INSERT INTO listing_reports (listing_id, reporter_id, reason) VALUES ($1,$2,$3) RETURNING id", [carA, buyer, reason])))[0].id;
const rWrong = await report("wrong_details");
await refused("only an admin can uphold", () => as(seller, () => q("SELECT public.conscience_uphold_report($1,'x')", [rWrong])), /Only admins/);
await refused("only sold-or-unavailable reports count", () => as(admin, () => q("SELECT public.conscience_uphold_report($1,'x')", [rWrong])), /Only a report/);
await q("UPDATE listing_reports SET status='dismissed' WHERE id=$1", [rWrong]);
const rSold = await report("sold_or_unavailable");
await refused("an evidence note is required", () => as(admin, () => q("SELECT public.conscience_uphold_report($1,'  ')", [rSold])), /evidence/);
await step("admin upholds the report", () => as(admin, () => q("SELECT public.conscience_uphold_report($1,'Buyer sent the sale photo')", [rSold])));
ok("report is resolved", (await q("SELECT status FROM listing_reports WHERE id=$1", [rSold]))[0].status === "resolved");
const c6 = await cycle();
ok("the lie is on the open cycle", (await findings(c6.id)).some((f) => f.kind === "availability_lie" && f.status === "upheld"));
await step("seller marks the car sold", () => as(seller, () => q("UPDATE car_listings SET availability_status='sold' WHERE id=$1", [carA])));
await step("seller confirms car B", () => confirmCar(carB));
await toDay12(c6); await refresh();
const before6 = await points(seller);
await toDay14(c6); await refresh();
ok("an upheld lie still costs -8 after the car is fixed", (await points(seller)) - before6 === -8, (await points(seller)) - before6);
ok("a cycle with a lie is flagged", (await lastSealed()).outcome === "flagged");

const pubC = (await as(null, () => q("SELECT * FROM get_public_conscience($1)", [seller])))[0];
ok("public record shows sealed and clean counts", pubC.cycles_sealed === 6 && pubC.clean_cycles === 3, JSON.stringify(pubC));
await step("turning Conscience off pauses it", async () => { await as(admin, () => q("UPDATE platform_features SET mode='preview' WHERE feature='conscience'")); await refresh(); });
ok("public record is hidden while off", (await as(null, () => q("SELECT * FROM get_public_conscience($1)", [seller]))).length === 0);
await as(admin, () => q("UPDATE platform_features SET mode='motorcars' WHERE feature='conscience'"));

// Argus: the gate and the usage record belong to the server function alone
const asService = async (fn) => { await db.exec("SET ROLE service_role"); try { return await fn(); } finally { await db.exec("RESET ROLE"); } };
const gate = async (u = buyer) => (await asService(() => q("SELECT public.argus_gate($1) g", [u])))[0].g;
const spend = (u, cost, outcome = "answered") => asService(() => q("SELECT public.argus_record_usage($1,'search','claude-opus-5-5',100,10,$2,$3)", [u, cost, outcome]));
ok("nothing is spent until a cap is set", (await gate()) === "budget", await gate());
await refused("users can't check the gate", () => as(buyer, () => q("SELECT public.argus_gate($1)", [buyer])));
await refused("users can't record usage", () => as(buyer, () => q("SELECT public.argus_record_usage($1,'search','m',1,1,0,'answered')", [buyer])));
ok("users can't raise the cap", (await as(buyer, () => q("UPDATE argus_settings SET monthly_cap_usd=1000 RETURNING id"))).length === 0);
await refused("users can't see spending", () => as(buyer, () => q("SELECT * FROM get_argus_budget()")), /Only admins/);
ok("users can't read usage", (await as(buyer, () => q("SELECT id FROM argus_usage"))).length === 0);
await step("admin sets a cap", () => as(admin, () => q("UPDATE argus_settings SET monthly_cap_usd=1, daily_questions_per_user=2")));
ok("under the cap Claude may be used", (await gate()) === "ok", await gate());
await step("two questions are recorded, one failed", async () => { await spend(buyer, 0.1); await spend(buyer, 0.1, "failed"); });
ok("failed questions count towards the daily limit", (await gate()) === "daily_limit", await gate());
ok("someone else can still ask", (await gate(stranger)) === "ok");
await spend(stranger, 0.8);
ok("at the cap everyone stops", (await gate(stranger)) === "budget" && (await gate(admin)) === "budget");
const budget = (await as(admin, () => q("SELECT * FROM get_argus_budget()")))[0];
ok("admin sees the month's spending", Number(budget.spent_this_month_usd) === 1 && budget.questions_this_month === 3, JSON.stringify(budget));
ok("no question text is stored", !(await q("SELECT column_name FROM information_schema.columns WHERE table_name='argus_usage'")).some((c) => /question|prompt|content/.test(c.column_name)));
await as(admin, () => q("UPDATE platform_features SET mode='preview' WHERE feature='argus'"));
ok("switched off, Claude is never called", (await gate(stranger)) === "off");
await as(admin, () => q("UPDATE platform_features SET mode='motorcars' WHERE feature='argus'"));

// Seller trust record: facts counted from chats, receipts and Conscience, readable by anyone
{
  const trust = async (ids, user = null) => as(user, () => q("SELECT * FROM get_seller_trust($1::uuid[])", [ids]));
  // Two older enquiries to the seller: one answered after 2 hours, one never answered
  const old = async (buyerId, askedHoursAgo, answeredAfterHours) => {
    const c = (await q("INSERT INTO conversations (listing_id,buyer_id,seller_id) VALUES ($1,$2,$3) RETURNING id", [car.id, buyerId, seller]))[0].id;
    await q("INSERT INTO messages (conversation_id,sender_id,content,created_at) VALUES ($1,$2,'Is it available?', now() - make_interval(hours => $3))", [c, buyerId, askedHoursAgo]);
    if (answeredAfterHours !== null) await q("INSERT INTO messages (conversation_id,sender_id,content,created_at) VALUES ($1,$2,'Yes', now() - make_interval(hours => $3))", [c, seller, askedHoursAgo - answeredAfterHours]);
  };
  await step("two older enquiries are recorded", async () => { await old(stranger, 72, 2); await old(admin, 48, null); });
  const rec = (await trust([seller]))[0];
  console.log("trust", JSON.stringify(rec));
  ok("anyone signed out can read a seller's record", !!rec);
  ok("enquiries under a day old don't count yet", rec.enquiries === 2, rec.enquiries);
  ok("one of two answered within a day", rec.replied_within_day === 1);
  ok("typical reply time is the answered one's", rec.median_reply_minutes === 120, rec.median_reply_minutes);
  const receipts = Number((await q("SELECT count(*) n FROM sale_receipts WHERE seller_id=$1 AND kind='final' AND buyer_confirmed_at IS NOT NULL", [seller]))[0].n);
  ok("confirmed sales match the receipts", rec.confirmed_sales === receipts, `${rec.confirmed_sales} vs ${receipts}`);
  ok("cycles are counted while Conscience is on", rec.cycles_sealed !== null && rec.clean_cycles <= rec.cycles_sealed);
  ok("upheld reports are counted", rec.upheld_reports === Number((await q("SELECT count(*) n FROM conscience_findings WHERE seller_id=$1 AND kind='availability_lie' AND status='upheld'", [seller]))[0].n));
  ok("phone verification shows while MID is on", typeof rec.phone_verified === "boolean");
  ok("a made-up id gets no record", (await trust(["99999999-9999-9999-9999-999999999999"])).length === 0);
  ok("one call returns several sellers", (await trust([seller, buyer, seller], buyer)).length === 2);
  ok("at most 50 sellers per call", (await trust([...Array(49).fill("99999999-9999-9999-9999-999999999999"), stranger, seller])).length === 1);
  await as(admin, () => q("UPDATE platform_features SET mode='preview' WHERE feature IN ('conscience','mid')"));
  const quiet = (await trust([seller]))[0];
  ok("with Conscience and MID off, their facts are left out", quiet.cycles_sealed === null && quiet.phone_verified === null);
  await as(admin, () => q("UPDATE platform_features SET mode='motorcars' WHERE feature IN ('conscience','mid')"));
  ok("the record reveals no messages or buyers", !Object.keys(rec).some((k) => /content|buyer|message|phone$/.test(k)), Object.keys(rec).join());
}

// Listing photos and video
{
  const bucket = "https://x.supabase.co/storage/v1/object/public/car-listing-images/";
  const photos = (n, start = 0) => Array.from({ length: n }, (_, i) => `('${car.id}','${bucket}p${start + i}.jpg',${start + i === 0},${start + i})`).join(",");
  await db.exec(`DELETE FROM car_listing_images WHERE listing_id='${car.id}'`);
  await step("seller adds 30 photos in their chosen order", () => as(seller, () => q(`INSERT INTO car_listing_images (listing_id,image_url,is_primary,position) VALUES ${photos(30)}`)));
  await refused("a 31st photo is refused", () => as(seller, () => q(`INSERT INTO car_listing_images (listing_id,image_url,is_primary,position) VALUES ('${car.id}','${bucket}x.jpg',false,29)`)), /up to 30 photos/);
  await db.exec(`DELETE FROM car_listing_images WHERE listing_id='${car.id}'`);
  await refused("31 photos in one go are refused", () => as(seller, () => q(`INSERT INTO car_listing_images (listing_id,image_url,is_primary,position) VALUES ${photos(30)},('${car.id}','${bucket}y.jpg',false,29)`)), /up to 30 photos/);
  await refused("a position outside 0 to 29 is refused", () => as(seller, () => q(`INSERT INTO car_listing_images (listing_id,image_url,is_primary,position) VALUES ('${car.id}','${bucket}z.jpg',true,30)`)), /position_check/);
  await step("seller adds a minute-long video", () => as(seller, () => q("UPDATE car_listings SET video_url=$2, video_poster_url=$3, video_seconds=60 WHERE id=$1", [car.id, bucket + "v.mp4", bucket + "v.jpg"])));
  await refused("a video over a minute is refused", () => as(seller, () => q("UPDATE car_listings SET video_seconds=95 WHERE id=$1", [car.id])), /video_seconds_check/);
  await refused("a video from another site is refused", () => as(seller, () => q("UPDATE car_listings SET video_url='https://evil.example/v.mp4' WHERE id=$1", [car.id])), /video_url_check/);
  ok("buyers can see the video", (await as(buyer, () => q("SELECT video_url FROM car_listings WHERE id=$1", [car.id])))[0]?.video_url === bucket + "v.mp4");
}

// Show me the car now (live look)
{
  const liveCar = await newCar("Lexus", "JTJBM7FX5E5000003");
  const lc = (await as(buyer, () => q("SELECT public.start_wavechat($1) id", [liveCar])))[0].id;
  const ask = (u = buyer) => as(u, () => q("SELECT public.request_live_look($1,$2) id", [lc, crypto.randomUUID()]));
  const upload = (u, name) => q("INSERT INTO storage.objects (bucket_id,name,owner) VALUES ('wavechat',$1,$2)", [name, u]);
  const answer = (u, req, path, type = "image", seconds = null) =>
    as(u, () => q("SELECT public.send_live_look($1,$2,$3,$4,$5,$6) id", [req, path, type, 200000, seconds, crypto.randomUUID()]));

  const early = `${lc}/live/early.jpg`;
  await upload(seller, early);
  await new Promise((r) => setTimeout(r, 20));
  await refused("the seller can't ask for a live look", () => ask(seller), /Only the buyer/);
  await refused("a stranger can't ask", () => ask(stranger), /not found/);
  let req;
  await step("buyer asks to see the car now", async () => { req = (await ask())[0].id; });
  await refused("one open request at a time", () => ask(), /already asked/);
  await refused("a picture taken before the request is refused", () => answer(seller, req, early), /after the buyer asks/);
  await refused("the buyer can't answer their own request", () => answer(buyer, req, early), /Only the seller/);
  await refused("a file that was never uploaded is refused", () => answer(seller, req, `${lc}/live/none.jpg`), /Upload the file first/);
  const strangers = `${lc}/live/stranger.jpg`;
  await upload(stranger, strangers);
  await refused("someone else's upload is refused", () => answer(seller, req, strangers), /Upload the file first/);
  await upload(seller, `${conv}/live/elsewhere.jpg`);
  await refused("a file from another conversation is refused", () => answer(seller, req, `${conv}/live/elsewhere.jpg`), /not valid/);
  const longClip = `${lc}/live/long.mp4`;
  await upload(seller, longClip);
  await refused("a live video over 15 seconds is refused", () => answer(seller, req, longClip, "video", 40), /15 seconds/);
  const fresh = `${lc}/live/fresh.mp4`;
  await upload(seller, fresh);
  let look;
  await step("seller answers with a fresh 12-second video", async () => { look = (await answer(seller, req, fresh, "video", 12))[0].id; });
  const lookRow = (await q("SELECT kind, attachment_type, attachment_duration, payload FROM messages WHERE id=$1", [look]))[0];
  ok("the answer is a live look with its timing", lookRow.kind === "live_look" && lookRow.attachment_type === "video" && lookRow.attachment_duration === 12 && Number(lookRow.payload.reply_seconds) >= 0, JSON.stringify(lookRow));
  ok("the request shows answered", (await q("SELECT payload->>'status' s FROM messages WHERE id=$1", [req]))[0].s === "answered");
  await refused("a request is answered once", () => answer(seller, req, fresh, "video", 12), /already been answered/);
  await refused("live looks can't be deleted", () => as(seller, () => q("SELECT public.delete_my_message($1)", [look])), /cannot be deleted/);
  await refused("a plain message can't carry a video", () => as(seller, () => q(`INSERT INTO messages (conversation_id,sender_id,content,attachment_path,attachment_type,attachment_name,attachment_size) VALUES ($1,$2,'',$3,'video','v.mp4',100)`, [lc, seller, `${lc}/v.mp4`])), /live looks/);
  await refused("buyers can't fake a live look", () => as(buyer, () => q(`INSERT INTO messages (conversation_id,sender_id,content,kind) VALUES ($1,$2,'x','live_look')`, [lc, buyer])), /WaveChat actions/);
  ok("the stranger sees none of it", (await as(stranger, () => q("SELECT id FROM messages WHERE conversation_id=$1", [lc]))).length === 0);

  await step("buyer asks again", async () => { req = (await ask())[0].id; });
  await q("UPDATE messages SET created_at = now() - interval '31 minutes' WHERE id=$1", [req]);
  const late = `${lc}/live/late.jpg`;
  await upload(seller, late);
  await refused("an answer after 30 minutes is refused", () => answer(seller, req, late), /expired/);
  await step("after it expires the buyer can ask once more", async () => { await ask(); });
  await refused("no more than 3 requests a day", async () => {
    await q("UPDATE messages SET payload = payload || '{\"status\":\"expired\"}' WHERE conversation_id=$1 AND kind='live_request'", [lc]);
    await ask();
  }, /3 times a day/);
  await as(seller, () => q("UPDATE car_listings SET availability_status='sold' WHERE id=$1", [liveCar])).catch(() => q("UPDATE car_listings SET availability_status='sold' WHERE id=$1", [liveCar]));
  await q("DELETE FROM messages WHERE conversation_id=$1 AND kind='live_request' AND created_at > now() - interval '1 minute'", [lc]);
  await refused("no live look once the car is not available", () => ask(), /not marked available/);
}

// Auto services directory
{
  const photo = "https://x.supabase.co/storage/v1/object/public/service-provider-photos/";
  const register = (u, fields = {}) => {
    const row = { kind: "business", name: "Tom's Auto Clinic", categories: ["mechanics", "diagnostics"], state: "Lagos", area: "Ikeja",
      address: "12 Allen Avenue", phone: "08051112222", photo_urls: [photo + "a.jpg"], cac_number: "RC 123456", ...fields };
    const keys = Object.keys(row);
    return as(u, () => q(`INSERT INTO service_providers (${keys.join(",")}) VALUES (${keys.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING id, status, user_id, verified_business`, Object.values(row)));
  };
  const listed = (cat = null, state = null) => as(null, () => q("SELECT * FROM get_public_service_providers($1,$2)", [cat, state]));
  const profile = (id) => as(null, () => q("SELECT * FROM get_public_service_provider($1)", [id]));
  const mine = async (u) => (await as(u, () => q("SELECT * FROM service_providers WHERE user_id=$1", [u])))[0];

  await refused("signed-out visitors can't register a provider", () => register(null), /permission|row-level|violates/);
  await refused("an unknown service type is refused", () => register(stranger, { categories: ["massage"] }), /categories_check/);
  await refused("more than 5 service types is refused", () => register(stranger, { categories: ["mechanics", "painters", "diagnostics", "auto-glass", "spare-parts", "tyres-wheels"] }), /categories_check/);
  await refused("a phone number that isn't Nigerian is refused", () => register(stranger, { phone: "12345" }), /phone_check/);
  await refused("a business without an address is refused", () => register(stranger, { address: null }), /business_address/);
  await refused("photos from another site are refused", () => register(stranger, { photo_urls: ["https://evil.example/a.jpg"] }), /photo_urls/);
  let tom;
  await step("a workshop registers, asking to be approved and verified", async () => {
    tom = (await as(stranger, () => q(`INSERT INTO service_providers (kind,name,categories,state,area,address,phone,cac_number,status,verified_business,user_id)
      VALUES ('business','Tom''s Auto Clinic','{mechanics,diagnostics}','Lagos','Ikeja','12 Allen Avenue','08051112222','RC 123456','approved',true,$1) RETURNING *`, [buyer])))[0];
  });
  ok("it waits for review, unverified, under the person's own account", tom.status === "pending" && !tom.verified_business && tom.user_id === stranger, JSON.stringify(tom));
  await refused("one provider record per account", () => register(stranger, { name: "Second shop" }), /duplicate|unique/);
  ok("the public can't see a pending provider", (await listed()).length === 0 && (await profile(tom.id)).length === 0);
  await as(stranger, () => q("UPDATE service_providers SET status='approved', verified_business=true, admin_note='ok' WHERE id=$1", [tom.id]));
  ok("a provider can't approve or verify themselves", (await mine(stranger)).status === "pending" && !(await mine(stranger)).verified_business);
  ok("other people can't read a provider's record", (await as(buyer, () => q("SELECT id FROM service_providers WHERE id=$1", [tom.id]))).length === 0);
  await as(buyer, () => q("UPDATE service_providers SET name='Hijacked' WHERE id=$1", [tom.id]));
  ok("other people can't change it", (await mine(stranger)).name === "Tom's Auto Clinic");

  let bala;
  await step("an individual mechanic registers without an address", async () => {
    bala = (await register(buyer, { kind: "individual", name: "Bala Roadside Mechanic", categories: ["mechanics"], state: "FCT", area: "Wuse", address: null, phone: "08031234567", cac_number: null, photo_urls: [] }))[0];
  });
  await step("admin approves and verifies the workshop", () => as(admin, () => q("UPDATE service_providers SET status='approved', verified_business=true WHERE id=$1", [tom.id])));
  await step("admin approves the individual", () => as(admin, () => q("UPDATE service_providers SET status='approved' WHERE id=$1", [bala.id])));
  await refused("individuals can't be marked verified businesses", () => as(admin, () => q("UPDATE service_providers SET verified_business=true WHERE id=$1", [bala.id])), /verified_business/);
  ok("approval records when it was reviewed", Boolean((await mine(stranger)).reviewed_at));

  const all = await listed();
  ok("both approved providers are listed, verified business first", all.length === 2 && all[0].id === tom.id, JSON.stringify(all.map((r) => r.name)));
  ok("filter by service type", (await listed("diagnostics")).map((r) => r.id).join() === tom.id);
  ok("filter by state", (await listed(null, "FCT")).map((r) => r.id).join() === bala.id);
  ok("the list hides phone numbers, CAC and documents", !Object.keys(all[0]).some((k) => /phone|cac|document|admin|user/.test(k)), Object.keys(all[0]).join());
  const page = (await profile(tom.id))[0];
  ok("the profile shows how to reach them", page?.phone === "08051112222" && page.address === "12 Allen Avenue");
  ok("the profile never shows CAC, documents, notes or the owner's account", !Object.keys(page).some((k) => /cac|document|admin|user/.test(k)), Object.keys(page).join());
  const counts = Object.fromEntries((await as(null, () => q("SELECT * FROM get_service_category_counts()"))).map((r) => [r.category, r.providers]));
  ok("service type counts", counts.mechanics === 2 && counts.diagnostics === 1, JSON.stringify(counts));

  await as(stranger, () => q("UPDATE service_providers SET area='Ikeja GRA', opening_hours='Mon-Sat 8am-6pm' WHERE id=$1", [tom.id]));
  ok("everyday edits keep the provider listed", (await mine(stranger)).status === "approved" && (await mine(stranger)).verified_business);
  await as(stranger, () => q("UPDATE service_providers SET name='Tom Motors' WHERE id=$1", [tom.id]));
  ok("a new name goes back for review and loses the badge until checked", (await mine(stranger)).status === "pending" && !(await mine(stranger)).verified_business);
  await as(admin, () => q("UPDATE service_providers SET status='rejected', admin_note='Send a clear CAC certificate' WHERE id=$1", [tom.id]));
  await as(stranger, () => q("UPDATE service_providers SET cac_number='RC 654321' WHERE id=$1", [tom.id]));
  ok("a rejected provider who fixes their details is reviewed again", (await mine(stranger)).status === "pending");
  await as(admin, () => q("UPDATE service_providers SET status='suspended' WHERE id=$1", [bala.id]));
  await as(buyer, () => q("UPDATE service_providers SET description='Back again' WHERE id=$1", [bala.id]));
  ok("a suspended provider stays suspended and hidden", (await mine(buyer)).status === "suspended" && (await profile(bala.id)).length === 0);
}

// ── Cleanup file test (supabase/live): runs last, as it deletes the test buyer ──
{
  const finder = readFileSync("supabase/live/01_find_test_data.sql", "utf8");
  const rows = await q(finder);
  ok("finder lists accounts, dealers and cars", ["account", "car"].every((k) => rows.some((r) => r.kind === k)), JSON.stringify(rows.slice(0, 3)));
  ok("finder marks the admin", rows.some((r) => r.name === "a@x.ng" && /ADMIN/.test(r.details)));

  const base = readFileSync("supabase/live/02_cleanup_test_data.sql", "utf8");
  const withSettings = (emails, go, listingIds = []) => base
    .replace("'test-account@example.com'", emails.map((e) => `'${e}'`).join(", "))
    .replace("ARRAY[]::uuid[] AS listing_ids", `ARRAY[${listingIds.map((i) => `'${i}'`).join(",")}]::uuid[] AS listing_ids`)
    .replace("false AS really_delete", `${go} AS really_delete`);
  const run = async (sql) => { try { const res = await db.exec(sql); return res.at(-1).rows; } catch (e) { await db.exec("ROLLBACK"); throw e; } };
  const count = async (sqlText) => Number((await q(sqlText))[0].n);
  const snapshot = async () => ({
    users: await count("SELECT count(*) n FROM auth.users"),
    listings: await count("SELECT count(*) n FROM car_listings"),
    convs: await count("SELECT count(*) n FROM conversations"),
    receipts: await count("SELECT count(*) n FROM sale_receipts"),
    events: await count("SELECT count(*) n FROM inventory_events"),
    ledger: await count("SELECT count(*) n FROM mid_score_ledger"),
  });

  const before = await snapshot();
  console.log("before cleanup", JSON.stringify(before));
  ok("there are receipts and chats to clean", before.receipts > 0 && before.convs > 0);

  await refused("an unknown email stops the cleanup", () => run(withSettings(["nobody@x.ng"], true)), /No account with this email/);
  await refused("an admin account is refused", () => run(withSettings(["a@x.ng"], true)), /Refusing to remove an admin/);
  ok("refusals changed nothing", JSON.stringify(await snapshot()) === JSON.stringify(before));

  const dry = await run(withSettings(["b@x.ng"], false));
  console.log("dry run", JSON.stringify(dry));
  ok("dry run reports what would go", dry.length > 0 && dry.every((r) => /Would remove/.test(r.result)));
  ok("dry run changes nothing", JSON.stringify(await snapshot()) === JSON.stringify(before));

  const sellerPointsBefore = await count(`SELECT coalesce(sum(points),0) n FROM mid_score_ledger WHERE user_id='${seller}'`);
  const sellerReceiptPoints = await count(`SELECT coalesce(sum(points),0) n FROM mid_score_ledger WHERE user_id='${seller}' AND source_ref IN (SELECT 'sale_receipts:'||id FROM sale_receipts WHERE buyer_id='${buyer}')`);
  const sellerListings = await count(`SELECT count(*) n FROM car_listings WHERE user_id='${seller}'`);

  const done = await run(withSettings(["b@x.ng"], true));
  console.log("real run", JSON.stringify(done));
  ok("real run reports removals", done.length > 0 && done.every((r) => r.result === "Removed"));
  ok("the test buyer is gone everywhere",
    (await count(`SELECT count(*) n FROM auth.users WHERE id='${buyer}'`)) === 0
    && (await count(`SELECT count(*) n FROM conversations WHERE buyer_id='${buyer}'`)) === 0
    && (await count(`SELECT count(*) n FROM sale_receipts WHERE buyer_id='${buyer}'`)) === 0
    && (await count(`SELECT count(*) n FROM mid_score_ledger WHERE user_id='${buyer}'`)) === 0
    && (await count(`SELECT count(*) n FROM profiles WHERE id='${buyer}'`)) === 0);
  ok("the real seller keeps their cars", (await count(`SELECT count(*) n FROM car_listings WHERE user_id='${seller}'`)) === sellerListings);
  ok("the seller loses only points earned from the test buyer",
    Math.round((await count(`SELECT coalesce(sum(points),0) n FROM mid_score_ledger WHERE user_id='${seller}'`)) * 100) === Math.round((sellerPointsBefore - sellerReceiptPoints) * 100),
    `${sellerPointsBefore} - ${sellerReceiptPoints} vs ${await count(`SELECT coalesce(sum(points),0) n FROM mid_score_ledger WHERE user_id='${seller}'`)}`);
  await refused("history is locked again afterwards", () => q("DELETE FROM inventory_events WHERE id = (SELECT min(id) FROM inventory_events)"), /cannot be changed or deleted/);
  ok("all four locks are back on", (await count("SELECT count(*) n FROM pg_trigger WHERE tgname IN ('keep_inventory_events','keep_sale_receipts','keep_conscience_cycles','keep_conscience_findings') AND tgenabled = 'O'")) === 4);

  const oneCar = (await q(`SELECT id FROM car_listings WHERE user_id='${seller}' LIMIT 1`))[0].id;
  await run(withSettings([], true, [oneCar]));
  ok("a single car can be removed on its own, with its history",
    (await count(`SELECT count(*) n FROM car_listings WHERE id='${oneCar}'`)) === 0
    && (await count(`SELECT count(*) n FROM inventory_events WHERE listing_id='${oneCar}'`)) === 0
    && (await count(`SELECT count(*) n FROM auth.users WHERE id='${seller}'`)) === 1);
}

console.log(`\n${pass} passed, ${fail} failed`);
