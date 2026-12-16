"use client";

/**
 * Vendor cart (`/cart/:shopId`)
 *
 * Web version of the app's `VendorOrderScreen`: the items of one vendor with
 * quantity steppers and remove buttons, the subtotal before shipping, "Add
 * more from this vendor" and "Start Purchase". Starting a purchase continues
 * in the mobile app (chat with the vendor), as it does on the product page.
 *
 * @module components/cart/VendorCartDetail
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { IoAdd, IoArrowBack, IoCartOutline, IoRemove, IoTrashOutline } from "react-icons/io5";
import DownloadAppGate from "../DownloadAppGate";
import {
  VENDOR_CART_EVENT,
  VendorCartError,
  cartSubtotal,
  fetchVendorCartLines,
  formatNaira,
  lineTotal,
  removeVendorCartLine,
  setVendorCartQty,
} from "../../lib/vendorCart";
import { CartMedia, ShopAvatar, VendorCartShell } from "./VendorCartParts";

/** @param {{ shopId: number }} props */
export default function VendorCartDetail({ shopId }) {
  const [lines, setLines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [busyId, setBusyId] = useState(0);
  const [gateOpen, setGateOpen] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      setError("");
      try {
        setLines(await fetchVendorCartLines(shopId));
        setSignedOut(false);
      } catch (cause) {
        setLines([]);
        if (cause instanceof VendorCartError && cause.status === 401) setSignedOut(true);
        else setError(cause instanceof Error ? cause.message : "Could not load this vendor cart.");
      } finally {
        setLoading(false);
      }
    },
    [shopId],
  );

  useEffect(() => {
    void load();
    const refresh = () => void load(true);
    window.addEventListener(VENDOR_CART_EVENT, refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener(VENDOR_CART_EVENT, refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [load]);

  const first = lines[0];
  const shopName = first?.shopName || "Vendor";
  const shopLogo = first?.shopLogo || "";
  const shopSlug = first?.shopSlug || "";
  const subtotal = cartSubtotal(lines);
  const canStart = lines.length > 0;
  const addMoreHref = shopSlug ? `/store/${encodeURIComponent(shopSlug)}` : "/explore";

  const changeQty = async (line, next) => {
    const qty = Math.max(1, Math.min(99, Math.trunc(next)));
    if (qty === line.qty || busyId) return;
    setBusyId(line.cartItemId);
    setNotice("");
    try {
      setLines(await setVendorCartQty(line.cartItemId, qty));
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not update the quantity.");
    } finally {
      setBusyId(0);
    }
  };

  const remove = async (line) => {
    if (busyId) return;
    setBusyId(line.cartItemId);
    setNotice("");
    try {
      setLines(await removeVendorCartLine(line.cartItemId));
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not remove this item.");
    } finally {
      setBusyId(0);
    }
  };

  const startPurchase = async () => {
    if (!canStart) return;
    setNotice("");
    try {
      const fresh = await fetchVendorCartLines(shopId);
      setLines(fresh);
      if (!fresh.length) {
        setNotice("Add items from this vendor before starting purchase.");
        return;
      }
    } catch {
      setNotice("Could not load this vendor cart. Try again in a moment.");
      return;
    }
    setGateOpen(true);
  };

  return (
    <VendorCartShell>
      <div className="vc-stack vc-detail">
        <div className="vc-head">
          <Link href="/cart" className="vc-back">
            <IoArrowBack size={16} /> Vendor carts
          </Link>
          <div className="vc-detail__title">
            <ShopAvatar name={shopName} logo={shopLogo} size="sm" />
            <h1 className="vc-title">{loading ? "Vendor cart" : shopName}</h1>
          </div>
          <p className="vc-muted">
            Items from this vendor only. Shipping is set once, after you start the purchase.
          </p>
        </div>

        {loading ? (
          <div className="vc-center" role="status">
            <div className="vc-spinner" aria-label="Loading vendor cart" />
          </div>
        ) : signedOut ? (
          <div className="vc-center">
            <IoCartOutline size={56} />
            <h2 className="vc-empty__title">Sign in to see this cart</h2>
            <Link href={`/auth/login?next=/cart/${shopId}`} className="vc-btn">Sign in</Link>
          </div>
        ) : error ? (
          <div className="vc-center" role="alert">
            <p className="vc-muted">{error}</p>
            <button type="button" className="vc-btn" onClick={() => void load()}>Try again</button>
          </div>
        ) : lines.length === 0 ? (
          <div className="vc-center">
            <IoCartOutline size={56} />
            <h2 className="vc-empty__title">No items yet</h2>
            <p className="vc-muted">Add products from this vendor.</p>
            <Link href={addMoreHref} className="vc-btn">Browse this vendor</Link>
          </div>
        ) : (
          <div className="vc-lines">
            {lines.map((line) => (
              <div className="vc-line" key={line.key || line.cartItemId}>
                <CartMedia uri={line.image} className="vc-line__thumb" />
                <div className="vc-line__body">
                  <div className="vc-line__title">{line.title}</div>
                  {line.variantLabel ? <div className="vc-line__meta">{line.variantLabel}</div> : null}
                  <div className="vc-line__price">{formatNaira(lineTotal(line))}</div>
                  <div className="vc-qty" role="group" aria-label={`Quantity for ${line.title}`}>
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      disabled={line.qty <= 1 || busyId === line.cartItemId}
                      onClick={() => void changeQty(line, line.qty - 1)}
                    >
                      <IoRemove size={18} />
                    </button>
                    <span>{line.qty}</span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      disabled={line.qty >= 99 || busyId === line.cartItemId}
                      onClick={() => void changeQty(line, line.qty + 1)}
                    >
                      <IoAdd size={18} />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="vc-line__delete"
                  onClick={() => void remove(line)}
                  disabled={busyId === line.cartItemId}
                  aria-label={`Remove ${line.title} from vendor cart`}
                >
                  <IoTrashOutline size={18} />
                </button>
              </div>
            ))}
          </div>
        )}

        {!loading && !signedOut && !error ? (
          <div className="vc-footer">
            <div className="vc-footer__total">
              <span>Subtotal (before shipping)</span>
              <strong>{formatNaira(subtotal)}</strong>
            </div>
            {notice ? <p className="vc-footer__notice" role="alert">{notice}</p> : null}
            <Link href={addMoreHref} className="vc-btn vc-btn--ghost">Add more from this vendor</Link>
            <button type="button" className="vc-btn" disabled={!canStart} onClick={() => void startPurchase()}>
              Start Purchase
            </button>
          </div>
        ) : null}
      </div>

      {gateOpen ? (
        <DownloadAppGate
          onClose={() => setGateOpen(false)}
          title="Continue in the DeeDyte app"
          message="To chat with the vendor and complete this purchase, continue in the DeeDyte mobile app. Download it from the App Store or Play Store."
        />
      ) : null}
    </VendorCartShell>
  );
}
