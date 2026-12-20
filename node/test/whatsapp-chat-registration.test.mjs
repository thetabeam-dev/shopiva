import test from "node:test";
import assert from "node:assert/strict";
import { parseWebhook } from "../dist/whatsapp/inbound.js";
import {
  cleanRegistrationName,
  FIRST_NAME_PROMPT,
  LAST_NAME_PROMPT,
  registrationNameError,
} from "../dist/whatsapp/chatRegistration.js";

test("registration names are trimmed and empty values are rejected", () => {
  assert.equal(cleanRegistrationName("  Ada  Okeke "), "Ada Okeke");
  assert.equal(registrationNameError("   ", "first"), "Please enter your first name.");
  assert.equal(registrationNameError("", "last"), "Please enter your last name.");
  assert.equal(registrationNameError("Ada", "first"), null);
});

test("chat registration prompts ask only for names", () => {
  assert.match(FIRST_NAME_PROMPT, /first name/);
  assert.match(LAST_NAME_PROMPT, /last name/);
  assert.equal(FIRST_NAME_PROMPT.includes("email"), false);
  assert.equal(LAST_NAME_PROMPT.includes("phone"), false);
});

test("webhook identity comes from wa_id and profile name stays separate", () => {
  const parsed = parseWebhook({
    entry: [{
      changes: [{
        field: "messages",
        value: {
          contacts: [{ wa_id: "2348012345678", profile: { name: "WhatsApp Nick" } }],
          messages: [{
            id: "wamid.1",
            from: "2348012345678",
            timestamp: "1710000000",
            type: "text",
            text: { body: "Ada" },
          }],
        },
      }],
    }],
  });
  assert.equal(parsed.messages[0].from, "2348012345678");
  assert.equal(parsed.messages[0].profileName, "WhatsApp Nick");
});
