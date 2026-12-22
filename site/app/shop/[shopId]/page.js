import DeferredInstallLanding from "@/components/DeferredInstallLanding";
import { getStorefrontShopBySlug } from "@/lib/storefrontProducts";
import { query } from "@/app/api/lib/database";

async function shopName(shopId) {
  if (/^\d+$/.test(shopId)) {
    const result = await query(
      `SELECT name, slug FROM shops WHERE id = $1 AND isactive = true LIMIT 1`,
      [Number(shopId)],
    ).catch(() => null);
    return String(result?.rows?.[0]?.name ?? "").trim();
  }
  const shop = await getStorefrontShopBySlug(shopId).catch(() => null);
  return String(shop?.name ?? "").trim();
}

export default async function ShopInstallPage({ params }) {
  const resolved = params && typeof params.then === "function" ? await params : params;
  const shopId = String(resolved?.shopId ?? "").trim();
  const name = shopId ? await shopName(shopId) : "";
  return (
    <DeferredInstallLanding
      destination={`/shop/${encodeURIComponent(shopId)}`}
      title={name ? `Open ${name} in DeeDyte` : "Open this shop in DeeDyte"}
      message="If DeeDyte is installed, this link opens the shop in the app. Otherwise copy the link and install DeeDyte."
    />
  );
}
