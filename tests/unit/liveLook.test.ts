import { test } from "node:test";
import assert from "node:assert/strict";
import { liveMinutesLeft, liveReplyLabel, liveRequestState } from "@/lib/wavechat";
import { liveStampText } from "@/lib/watermark";

const asked = "2026-11-13T10:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(asked) + minutes * 60_000);

test("a live-look request is open for 30 minutes, then expires", () => {
  assert.equal(liveRequestState({ createdAt: asked, payload: { status: "open" } }, at(0)), "open");
  assert.equal(liveRequestState({ createdAt: asked, payload: { status: "open" } }, at(29.9)), "open");
  assert.equal(liveRequestState({ createdAt: asked, payload: { status: "open" } }, at(30)), "expired");
});

test("an answered request stays answered", () => {
  assert.equal(liveRequestState({ createdAt: asked, payload: { status: "answered" } }, at(90)), "answered");
});

test("minutes left count down and never show zero while open", () => {
  assert.equal(liveMinutesLeft(asked, at(0)), 30);
  assert.equal(liveMinutesLeft(asked, at(12.5)), 18);
  assert.equal(liveMinutesLeft(asked, at(29.95)), 1);
});

test("reply time reads plainly", () => {
  assert.equal(liveReplyLabel(20), "under a minute after the buyer asked");
  assert.equal(liveReplyLabel(250), "4 min after the buyer asked");
  assert.equal(liveReplyLabel(Number.NaN), "under a minute after the buyer asked");
});

test("the stamp shows LIVE with the Lagos date and time", () => {
  const text = liveStampText(new Date("2026-11-13T13:41:00.000Z"));
  assert.match(text, /^LIVE · /);
  assert.match(text, /13 Nov 2026/);
  // 13:41 UTC is 14:41 in Lagos; browsers may show it as 2:41 pm
  assert.match(text, /(14|2):41/);
});
