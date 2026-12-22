import DeferredInstallLanding from "@/components/DeferredInstallLanding";
import { getStorefrontProductById } from "@/lib/storefrontProducts";

export default async function ProductInstallPage({ params }) {
  const resolved = params && typeof params.then === "function" ? await params : params;
  const productId = String(resolved?.productId ?? "").trim();
  const product = /^\d+$/.test(productId) ? await getStorefrontProductById(productId).catch(() => null) : null;
  const name = String(product?.name ?? product?.title ?? "").trim();
  return (
    <DeferredInstallLanding
      destination={`/product/${encodeURIComponent(productId)}`}
      title={name ? `Open ${name} in DeeDyte` : "Open this product in DeeDyte"}
      message="If DeeDyte is installed, this link opens the product in the app. Otherwise copy the link and install DeeDyte."
    />
  );
}
