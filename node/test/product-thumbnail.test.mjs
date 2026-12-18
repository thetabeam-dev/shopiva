import test from "node:test";
import assert from "node:assert/strict";
import { classifyMediaUrl, selectProductThumbnail } from "../dist/media/productThumbnail.js";

const video = "https://cdn.example/products/clip.mp4";
const image = "https://cdn.example/products/front.jpg";
const secondImage = "https://cdn.example/products/side.png";

test("video first and image second selects the image", () => {
  assert.equal(selectProductThumbnail([video, image]), image);
});

test("image first and video second selects the image", () => {
  assert.equal(selectProductThumbnail([image, video]), image);
});

test("mixed media selects the first valid image", () => {
  assert.equal(selectProductThumbnail([video, secondImage, image]), secondImage);
});

test("video-only media keeps the first video", () => {
  assert.equal(selectProductThumbnail([video, "https://cdn.example/products/clip.mov"]), video);
});

test("empty media collection returns null", () => {
  assert.equal(selectProductThumbnail([]), null);
  assert.equal(selectProductThumbnail(null), null);
});

test("malformed media URLs are skipped", () => {
  assert.equal(selectProductThumbnail(["not a url", "https://", image]), image);
  assert.equal(selectProductThumbnail(["", "   ", "https://bad url"]), null);
});

test("existing video thumbnail with an image is replaced", () => {
  const current = video;
  const next = selectProductThumbnail([video, image]);
  assert.equal(classifyMediaUrl(current), "video");
  assert.equal(next, image);
});

test("existing video thumbnail with no image stays unchanged", () => {
  const current = video;
  const next = selectProductThumbnail([video, "https://cdn.example/products/other.webm"]);
  assert.equal(next, current);
});

test("signed and query-string image URLs are recognized", () => {
  const signed = "https://cdn.example/products/front.jpg?X-Amz-Signature=abc&expires=1";
  const encoded = "https://cdn.example/products/front%2Ejpg?token=1";
  const transformed = "https://res.cloudinary.com/demo/image/upload/w_400,f_auto/sample";
  assert.equal(classifyMediaUrl(signed), "image");
  assert.equal(classifyMediaUrl(encoded), "image");
  assert.equal(classifyMediaUrl(transformed), "image");
  assert.equal(selectProductThumbnail([`${video}?download=1`, signed]), signed);
});

test("MIME type wins over a misleading extension", () => {
  assert.equal(
    selectProductThumbnail([
      { url: "https://cdn.example/products/file.bin", mimeType: "video/mp4" },
      { url: "https://cdn.example/products/photo.bin", mimeType: "image/jpeg" },
    ]),
    "https://cdn.example/products/photo.bin",
  );
});
