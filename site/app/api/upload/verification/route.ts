import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import { getJwtSecret } from "../../lib/jwt";
import { readEntrepreneurToken } from "../../lib/entrepreneurToken";
import { uploadToR2 } from "@/lib/r2";

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export async function POST(request: NextRequest) {
  try {
    const token = readEntrepreneurToken(request);
    if (!token) {
      return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
    }
    const secret = getJwtSecret();
    if (!secret) {
      return NextResponse.json(
        { error: "Server auth misconfiguration." },
        { status: 500 }
      );
    }
    jwt.verify(token, secret);

    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "Missing file." }, { status: 400 });
    }

    const mime = file.type || "application/octet-stream";
    if (!ALLOWED.has(mime)) {
      return NextResponse.json(
        { error: "Only JPEG, PNG, WebP, or PDF files are allowed." },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length > MAX_BYTES) {
      return NextResponse.json(
        { error: "File is too large (max 8MB)." },
        { status: 400 }
      );
    }

    const uploaded = await uploadToR2({
      buffer: buf,
      mime,
      folder: "deedyte/verification",
      originalName: typeof file.name === "string" ? file.name : undefined,
    });

    return NextResponse.json({
      url: uploaded.url,
      publicId: uploaded.publicId,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "JsonWebTokenError") {
      return NextResponse.json({ error: "Invalid or expired session." }, { status: 401 });
    }
    console.error("Verification upload error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed." },
      { status: 500 }
    );
  }
}
