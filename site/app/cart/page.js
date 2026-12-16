import VendorCartList from "../../components/cart/VendorCartList";

export const metadata = {
  title: "Vendor carts | DeeDyte",
  robots: { index: false, follow: false },
};

/** Vendor carts: one cart per shop (same as the app's Cart tab). */
export default function CartPage() {
  return <VendorCartList />;
}
