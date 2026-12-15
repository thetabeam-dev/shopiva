import { NextResponse } from 'next/server';
import { r2PublicBase } from '@/lib/r2';

export const dynamic = "force-dynamic";

/** Migrated marketing logo object key in the shared R2 bucket. */
const LOGO_OBJECT_KEY = 'WhatsApp_Image_2026-09-22_at_22.45.49.jpg';

export async function GET() {
  const base = r2PublicBase();
  const imageUrl = base
    ? `${base}/${LOGO_OBJECT_KEY}`
    : `https://pub-202deb1e2b0548a1bcc1e3ff1928ef61.r2.dev/${LOGO_OBJECT_KEY}`;
  const res = await fetch(imageUrl);
  if (!res.ok) {
    return NextResponse.json({ error: 'Logo unavailable.' }, { status: 502 });
  }
  const buffer = await res.arrayBuffer();

  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': buffer.byteLength.toString(),
      'Cache-Control': 'public, max-age=86400',
    },
    status: 200,
  });
}
