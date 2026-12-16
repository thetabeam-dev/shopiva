import { notFound } from "next/navigation";
import VendorCartDetail from "../../../components/cart/VendorCartDetail";

export const metadata = {
  title: "Vendor cart | DeeDyte",
  robots: { index: false, follow: false },
};

/** One vendor's cart (same as the app's Vendor-order screen). */
export default function VendorCartPage({ params }) {
  const shopId = Number(params.shopId);
  if (!Number.isInteger(shopId) || shopId <= 0) notFound();
  return <VendorCartDetail shopId={shopId} />;
}
