import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isTrustedMetaOrigin,
  parseEmbeddedSignupMessage,
  resolveWabaId,
} from "../event-validation.js";
import { createEmbeddedSignupCoordinator } from "../embedded-signup.js";
import { readTicketFromLocation } from "../deep-link.js";

describe("isTrustedMetaOrigin", () => {
  it("accepts facebook HTTPS origins", () => {
    assert.equal(isTrustedMetaOrigin("https://www.facebook.com"), true);
    assert.equal(isTrustedMetaOrigin("https://web.facebook.com"), true);
  });

  it("rejects other origins", () => {
    assert.equal(isTrustedMetaOrigin("https://evil.example"), false);
    assert.equal(isTrustedMetaOrigin("http://www.facebook.com"), false);
  });
});

describe("parseEmbeddedSignupMessage", () => {
  it("parses FINISH", () => {
    const parsed = parseEmbeddedSignupMessage({
      type: "WA_EMBEDDED_SIGNUP",
      event: "FINISH",
      data: {
        phone_number_id: "106540352242922",
        waba_id: "524126980791429",
        business_id: "2729063490586005",
      },
    });
    assert.equal(parsed.kind, "finish");
    assert.equal(resolveWabaId(parsed.data), "524126980791429");
  });

  it("parses CANCEL and ERROR", () => {
    assert.deepEqual(
      parseEmbeddedSignupMessage({
        type: "WA_EMBEDDED_SIGNUP",
        event: "CANCEL",
        data: { current_step: "PHONE_NUMBER_SETUP" },
      }),
      { kind: "cancel", currentStep: "PHONE_NUMBER_SETUP" },
    );

    const err = parseEmbeddedSignupMessage({
      type: "WA_EMBEDDED_SIGNUP",
      event: "ERROR",
      data: { error_message: "Name invalid" },
    });
    assert.equal(err.kind, "error");
  });

  it("ignores mid-flow and invalid payloads", () => {
    assert.equal(parseEmbeddedSignupMessage("nope").kind, "ignored");
    assert.equal(
      parseEmbeddedSignupMessage({
        type: "WA_EMBEDDED_SIGNUP",
        event: "PARTNER_ADDED",
        data: {},
      }).kind,
      "ignored",
    );
  });
});

describe("createEmbeddedSignupCoordinator", () => {
  it("submits once when code follows finish", () => {
    let count = 0;
    let last = null;
    const coordinator = createEmbeddedSignupCoordinator({
      onEvent: () => undefined,
      onReadyToSubmit: (payload) => {
        count += 1;
        last = payload;
      },
      graceMs: 50,
    });

    coordinator.ingestMessage("https://www.facebook.com", {
      type: "WA_EMBEDDED_SIGNUP",
      event: "FINISH",
      data: { waba_id: "w1", phone_number_id: "p1", business_id: "b1" },
    });
    assert.equal(count, 0);
    coordinator.setAuthorizationCode("code-1");
    assert.equal(count, 1);
    assert.equal(last.code, "code-1");
    coordinator.setAuthorizationCode("code-2");
    assert.equal(count, 1);
  });

  it("ignores untrusted origins", () => {
    let events = 0;
    const coordinator = createEmbeddedSignupCoordinator({
      onEvent: () => {
        events += 1;
      },
      onReadyToSubmit: () => undefined,
    });
    coordinator.ingestMessage("https://attacker.example", {
      type: "WA_EMBEDDED_SIGNUP",
      event: "FINISH",
      data: { waba_id: "x" },
    });
    assert.equal(events, 0);
  });
});

describe("readTicketFromLocation", () => {
  it("prefers fragment tickets", () => {
    assert.equal(
      readTicketFromLocation({
        hash: "#ticket=frag",
        search: "?ticket=query",
      }),
      "frag",
    );
  });
});
