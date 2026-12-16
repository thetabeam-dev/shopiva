"use client";

/**
 * Vendor carts (`/cart`)
 *
 * Web version of the app's `Cart` screen: one card per shop with its logo,
 * item count, product previews with prices and the subtotal. Opening a card
 * shows that vendor's cart; the trash icon clears it (after a confirmation).
 *
 * @module components/cart/VendorCartList
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { IoCartOutline, IoChevronForward, IoTrashOutline } from "react-icons/io5";
import {
  VENDOR_CART_EVENT,
  VendorCartError,
  clearVendorCart,
  fetchVendorCartLines,
  formatNaira,
  groupByShop,
} from "../../lib/vendorCart";
import { CartMedia, ConfirmDialog, ShopAvatar, VendorCartShell } from "./VendorCartParts";

export default function VendorCartList() {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [pendingClear, setPendingClear] = useState(null);
  const [clearingShopId, setClearingShopId] = useState(0);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const lines = await fetchVendorCartLines();
      setGroups(groupByShop(lines));
      setSignedOut(false);
    } catch (cause) {
      setGroups([]);
      if (cause instanceof VendorCartError && cause.status === 401) setSignedOut(true);
      else setError(cause instanceof Error ? cause.message : "Could not load your vendor carts.");
    } finally {
      setLoading(false);
    }
  }, []);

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

  const totalItems = useMemo(() => groups.reduce((sum, group) => sum + group.itemCount, 0), [groups]);

  const confirmClear = async () => {
    const group = pendingClear;
    if (!group) return;
    setClearingShopId(group.shopId);
    try {
      await clearVendorCart(group.shopId);
      setGroups((prev) => prev.filter((row) => row.shopId !== group.shopId));
    } catch {
      await load(true);
    } finally {
      setClearingShopId(0);
      setPendingClear(null);
    }
  };

  return (
    <VendorCartShell>
      <div className="vc-stack">
        <div className="vc-head">
          <h1 className="vc-title">Vendor carts</h1>
          {!loading && groups.length > 0 ? (
            <p className="vc-muted">
              {groups.length} vendor cart{groups.length === 1 ? "" : "s"} · {totalItems} item
              {totalItems === 1 ? "" : "s"}
            </p>
          ) : (
            <p className="vc-muted">Each shop has its own cart.</p>
          )}
        </div>

        {loading ? (
          <div className="vc-center" role="status">
            <div className="vc-spinner" aria-label="Loading vendor carts" />
            <p className="vc-muted">Loading vendor carts…</p>
          </div>
        ) : signedOut ? (
          <div className="vc-center">
            <IoCartOutline size={56} />
            <h2 className="vc-empty__title">Sign in to see your carts</h2>
            <p className="vc-muted">Your vendor carts are saved to your DeeDyte account.</p>
            <Link href="/auth/login?next=/cart" className="vc-btn">Sign in</Link>
          </div>
        ) : error ? (
          <div className="vc-center" role="alert">
            <p className="vc-muted">{error}</p>
            <button type="button" className="vc-btn" onClick={() => void load()}>Try again</button>
          </div>
        ) : groups.length === 0 ? (
          <div className="vc-center">
            <IoCartOutline size={56} />
            <h2 className="vc-empty__title">No vendor carts yet</h2>
            <p className="vc-muted">
              Add items from a shop to start a vendor cart. Each shop has its own cart.
            </p>
            <Link href="/explore" className="vc-btn">Explore shops</Link>
          </div>
        ) : (
          <div className="vc-list">
            {groups.map((group) => (
              <div className="vc-card" key={group.shopId}>
                <Link
                  href={`/cart/${group.shopId}`}
                  className="vc-card__link"
                  aria-label={`${group.shopName} vendor cart, ${group.itemCount} item${group.itemCount === 1 ? "" : "s"}`}
                >
                  <div className="vc-card__top">
                    <ShopAvatar name={group.shopName} logo={group.shopLogo} />
                    <div className="vc-card__meta">
                      <div className="vc-card__name">{group.shopName}</div>
                      <div className="vc-card__count">
                        {group.itemCount} item{group.itemCount === 1 ? "" : "s"}
                      </div>
                    </div>
                    <IoChevronForward size={20} color="#9e9e9e" />
                  </div>

                  {group.previews.length > 0 ? (
                    <div className="vc-previews">
                      {group.previews.map((item) => (
                        <div className="vc-preview" key={item.key}>
                          <CartMedia uri={item.uri} />
                          <span className="vc-preview__price">{formatNaira(item.price)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="vc-card__foot">
                    <span className="vc-muted">Subtotal</span>
                    <strong>{formatNaira(group.subtotal)}</strong>
                  </div>
                </Link>
                <button
                  type="button"
                  className="vc-card__delete"
                  onClick={() => setPendingClear(group)}
                  disabled={clearingShopId === group.shopId}
                  aria-label={`Clear ${group.shopName} vendor cart`}
                >
                  <IoTrashOutline size={20} />
                </button>
              </div>
            ))}
          </div>
        )}

        {!loading && !signedOut ? (
          <p className="vc-muted vc-foot">
            Looking for items you added with “Add to cart”?{" "}
            <Link href="/cart/items" className="vc-link">View checkout cart</Link>
          </p>
        ) : null}
      </div>

      {pendingClear ? (
        <ConfirmDialog
          title="Clear vendor cart?"
          confirmLabel="Clear all items"
          onConfirm={() => void confirmClear()}
          onCancel={() => setPendingClear(null)}
          busy={clearingShopId === pendingClear.shopId}
        >
          This will remove all items from <strong>{pendingClear.shopName || "this vendor"}</strong>’s cart. You
          can’t undo this.
        </ConfirmDialog>
      ) : null}
    </VendorCartShell>
  );
}
