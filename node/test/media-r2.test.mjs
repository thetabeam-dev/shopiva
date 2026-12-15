import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildObjectKey, extensionForMime, getR2Config, r2S3Endpoint } from "../dist/media/r2.js";

describe("R2 media helpers", () => {
  it("maps common mime types to extensions", () => {
    assert.equal(extensionForMime("image/jpeg"), "jpg");
    assert.equal(extensionForMime("image/png"), "png");
    assert.equal(extensionForMime("video/mp4"), "mp4");
    assert.equal(extensionForMime("application/pdf"), "pdf");
  });

  it("preserves folder prefixes in object keys", () => {
    const key = buildObjectKey("users/avatars/user-12", "image/jpeg", "photo.jpg");
    assert.match(key, /^users\/avatars\/user-12\/.+\.jpg$/);
  });

  it("builds shop logo and verification folders", () => {
    assert.match(buildObjectKey("shops/9/logo", "image/png"), /^shops\/9\/logo\/.+\.png$/);
    assert.match(
      buildObjectKey("deedyte/verification", "application/pdf", "cac.pdf"),
      /^deedyte\/verification\/.+\.pdf$/,
    );
  });

  it("requires full R2 env to be considered configured", () => {
    assert.equal(getR2Config({}), null);
    assert.equal(
      getR2Config({
        R2_ACCOUNT_ID: "acct",
        R2_BUCKET_NAME: "deedyte",
        R2_ACCESS_KEY_ID: "key",
        R2_SECRET_ACCESS_KEY: "secret",
        R2_PUBLIC_URL: "https://pub.example",
      })?.bucket,
      "deedyte",
    );
  });

  it("honors R2_ENDPOINT override", () => {
    const config = getR2Config({
      R2_ACCOUNT_ID: "acct",
      R2_BUCKET_NAME: "deedyte",
      R2_ACCESS_KEY_ID: "key",
      R2_SECRET_ACCESS_KEY: "secret",
      R2_PUBLIC_URL: "https://pub.example",
      R2_ENDPOINT: "https://acct.eu.r2.cloudflarestorage.com",
    });
    assert.equal(r2S3Endpoint(config), "https://acct.eu.r2.cloudflarestorage.com");
  });
});
