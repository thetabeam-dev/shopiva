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
  assert.equal(choice.title, "Variant A");
  assert.equal(choice.title.length <= 30, true);
  assert.equal(choice.metadata.length <= 20, true);
  assert.match(choice.description, /Colour: Yellow/);
  assert.match(choice.description, /Size: xxl/);
  assert.match(choice.description, /Material: wool/);
  assert.match(choice.description, /Condition: new/);
  assert.equal(choice.metadata, "NGN 25,000");
  assert.equal(choice.color, "#F9A825");
});

test("each variant keeps its own features together", () => {
  const choices = flowVariantChoices([
    { id: "1", price: 24500, stock: 4, attributes: { colour: "Black", size: "xl", material: "wool" } },
    { id: "2", price: 25000, stock: 6, attributes: { colour: "Yellow", size: "l", material: "cotton" } },
  ]);
  assert.match(choices[0].description, /Colour: Black/);
  assert.match(choices[0].description, /Size: xl/);
  assert.match(choices[0].description, /Material: wool/);
  assert.doesNotMatch(choices[0].description, /Yellow|cotton/);
  assert.match(choices[1].description, /Colour: Yellow/);
  assert.match(choices[1].description, /Size: l/);
  assert.match(choices[1].description, /Material: cotton/);
  assert.doesNotMatch(choices[1].description, /Black|wool/);
});

test("each listed option keeps its own features and price", () => {
  const choices = flowVariantChoices([
    { id: "1", price: 24500, stock: 4, attributes: { colour: "Black", size: "xl", material: "wool" } },
    { id: "2", price: 25000, stock: 6, attributes: { colour: "Yellow", size: "l", material: "cotton" } },
    { id: "3", price: 18000, stock: 0, attributes: { colour: "White", size: "m", material: "linen" } },
  ]);
  assert.equal(choices.length, 3);
  assert.match(choices[0].description, /Colour: Black/);
  assert.match(choices[0].description, /Size: xl/);
  assert.match(choices[0].description, /Material: wool/);
  assert.equal(choices[0].title, "Variant A");
  assert.equal(choices[0].metadata, "NGN 24,500");
  assert.doesNotMatch(choices[0].description, /Yellow|cotton/);
  assert.equal(choices[1].title, "Variant B");
  assert.match(choices[1].description, /Colour: Yellow/);
  assert.equal(choices[1].metadata, "NGN 25,000");
  assert.equal(choices[2].enabled, false);
  assert.match(choices[2].description, /Out of stock/);
});
