import { test } from "node:test";
import assert from "node:assert/strict";
import { moveItem, sortListingImages } from "@/lib/media";
import { fitWithin } from "@/lib/watermark";

test("moving a photo to the front makes it first and shifts the rest", () => {
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 2, 0), ["c", "a", "b", "d"]);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 3), ["b", "c", "d", "a"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 1, 2), ["a", "c", "b"]);
});

test("moves out of range change nothing", () => {
  const list = ["a", "b"];
  assert.equal(moveItem(list, 0, 5), list);
  assert.equal(moveItem(list, -1, 0), list);
  assert.equal(moveItem(list, 1, 1), list);
});

test("photos follow the seller's order", () => {
  const sorted = sortListingImages([
    { id: "c", is_primary: false, position: 2 },
    { id: "a", is_primary: true, position: 0 },
    { id: "b", is_primary: false, position: 1 },
  ]);
  assert.deepEqual(sorted.map((image) => image.id), ["a", "b", "c"]);
});

test("older photos without a position show primary first, then as saved", () => {
  const sorted = sortListingImages([
    { id: "x", is_primary: false, position: null },
    { id: "y", is_primary: true, position: null },
    { id: "z", is_primary: false },
  ]);
  assert.deepEqual(sorted.map((image) => image.id), ["y", "x", "z"]);
});

test("pictures shrink to fit, keep their shape and use even sizes", () => {
  assert.deepEqual(fitWithin(4000, 3000, 2000), { width: 2000, height: 1500 });
  assert.deepEqual(fitWithin(1080, 1920, 1280), { width: 720, height: 1280 });
  assert.deepEqual(fitWithin(800, 601, 2000), { width: 800, height: 602 });
});
