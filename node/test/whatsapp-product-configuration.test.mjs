import test from "node:test";
import assert from "node:assert/strict";
import {
  flowVariantChoices,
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

test("variant choices keep Flow title and metadata limits", () => {
  const [choice] = flowVariantChoices([{
    id: 11,
    price: 25000,
    stock: 15,
    attributes: { colour: "Yellow", size: "xxl", material: "wool", condition: "new" },
  }]);
  assert.equal(choice.title.length <= 30, true);
  assert.equal(choice.metadata.length <= 20, true);
  assert.match(choice.description, /NGN 25,000/);
  assert.equal(choice.metadata, "15 available");
  assert.equal(choice.color, "#F9A825");
});
