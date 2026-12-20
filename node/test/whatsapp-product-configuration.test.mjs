import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFlowOptionState,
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
  assert.match(choice.description, /Colour: Yellow/);
  assert.match(choice.description, /Size: xxl/);
  assert.match(choice.description, /Material: wool/);
  assert.match(choice.description, /Condition: new/);
  assert.match(choice.description, /NGN 25,000/);
  assert.equal(choice.metadata, "15 available");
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

test("option lists stay sequential and only offer real combinations", () => {
  const variants = [
    { id: "1", price: 15000, stock: 4, attributes: { colour: "Black", size: "40" } },
    { id: "2", price: 17000, stock: 2, attributes: { colour: "Black", size: "42" } },
    { id: "3", price: 18000, stock: 0, attributes: { colour: "White", size: "42" } },
    { id: "4", price: 16000, stock: 3, attributes: { colour: "Blue", size: "41" } },
    { id: "5", price: 17500, stock: 5, attributes: { colour: "Blue", size: "42" } },
  ];
  const start = buildFlowOptionState(variants, false, [], "1", 15000);
  assert.equal(start.has_attr_1, true);
  assert.equal(start.attr_1_label, "Select Size");
  assert.equal(start.has_attr_2, false);
  assert.equal(start.has_quantity, false);
  assert.deepEqual(start.attr_1_options.map((item) => item.id), ["40", "42", "41"]);

  const sized = buildFlowOptionState(variants, false, ["42"], "1", 15000);
  assert.equal(sized.has_attr_2, true);
  assert.equal(sized.attr_2_label, "Select Colour");
  assert.deepEqual(sized.attr_2_options.map((item) => item.id), ["Black", "White", "Blue"]);
  assert.equal(sized.attr_2_options.find((item) => item.id === "White").enabled, false);
  assert.equal(sized.has_quantity, false);

  const chosen = buildFlowOptionState(variants, false, ["42", "Black"], "2", 15000);
  assert.equal(chosen.has_complete_options, true);
  assert.equal(chosen.has_quantity, true);
  assert.equal(chosen.product_price, "NGN 17,000");
  assert.equal(chosen.total_label, "Total: NGN 34,000");
  assert.deepEqual(chosen.quantities.map((item) => item.id), ["1", "2"]);
  assert.equal(chosen.variant_id, "2");
});

test("products without options skip straight to quantity", () => {
  const state = buildFlowOptionState([], false, [], "1", 9500);
  assert.equal(state.has_options, false);
  assert.equal(state.has_quantity, true);
  assert.equal(state.has_attr_1, false);
});
