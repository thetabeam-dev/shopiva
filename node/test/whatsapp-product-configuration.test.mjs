import test from "node:test";
import assert from "node:assert/strict";
import {
  parseStrictFlowQuantity,
  quantityChoices,
} from "../dist/whatsapp/flowProductOptions.js";

test("quantity must be a whole number of at least 1", () => {
  assert.equal(parseStrictFlowQuantity("1"), 1);
  assert.equal(parseStrictFlowQuantity("3"), 3);
  assert.equal(parseStrictFlowQuantity("0"), null);
  assert.equal(parseStrictFlowQuantity("-2"), null);
  assert.equal(parseStrictFlowQuantity("1.5"), null);
  assert.equal(parseStrictFlowQuantity("two"), null);
});

test("quantity choices start at 1 and stop at available stock", () => {
  assert.deepEqual(quantityChoices(3).map((item) => item.id), ["1", "2", "3"]);
  assert.equal(quantityChoices(0)[0].id, "1");
});
