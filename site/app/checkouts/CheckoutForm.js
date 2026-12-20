"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { IoCheckmarkCircle, IoLockClosed } from "react-icons/io5";
import "./styles/xxl.css";
import "./styles/s.css";
import "../styles/xxl.css";
import CustomerHeader from "@/components/customers/Header";
import PageH1 from "@/components/PageH1";
import { API_BACKEND, buyerAuthHeaders } from "@/reusables/shopBackendAuth";
import { subscribeWalletCredited } from "@/lib/wallet";
import {
  estimateLocationShipping,
  evaluateDeliveryState,
  listAllDeliveryStates,
  normalizeShopDelivery,
  parseShopId,
} from "@/lib/vendorDelivery";
import { citiesForState, matchCity, matchNgState, ngStates } from "@/lib/ngZones";
import Image from "next/image";

const AUTH_URL = "/api/user/authorization";

const PAYSTACK_PUBLIC_KEY =
  (typeof process !== "undefined" && process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY) ||
  "pk_test_9d54d1840154258f2371f52ac12b73e19b25dad";

function isValidEmail(s) {
  const t = String(s || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);
}

function escrowNaira(goods) {
  const kobo = Math.round(Number(goods) * 100);
  if (!Number.isFinite(kobo) || kobo <= 0) return 0;
  const fee = Math.floor((kobo * 300) / 10000);
  return Math.min(150000, Math.max(3000, fee)) / 100;
}

function minimumBankTransfer(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value < 100 ? 100 : value;
}

function digitCount(s) {
  return (String(s || "").match(/\d/g) || []).length;
}

function isVideoUrl(url) {
  return /\.(mp4|webm|mov|m4v|ogv|ogg|avi|mkv)(\?|#|$)/i.test(String(url || ""));
}

function validateCheckoutFields(values, pickup) {
  const errors = {};
  const fname = String(values.fname || "").trim();
  if (fname.length < 2) {
    errors.fname = "Enter your first name.";
  }
  const lname = String(values.lname || "").trim();
  if (lname.length < 2) {
    errors.lname = "Enter your last name.";
  }

  const email = String(values.checkoutEmail || "").trim();
  if (!email) {
    errors.checkoutEmail = "Email is required.";
  } else if (!isValidEmail(email)) {
    errors.checkoutEmail = "Enter a valid email address.";
  }

  const phone = String(values.phone || "").trim();
  if (!phone) {
    errors.phone = "Phone number is required.";
  } else if (digitCount(phone) < 10) {
    errors.phone = "Enter a valid phone number (at least 10 digits).";
  }

  if (pickup) return errors;

  const street = String(values.street || "").trim();
  if (street.length < 5) {
    errors.street = "Enter a complete street address.";
  }
  const area1 = String(values.area1 || "").trim();
  if (!area1) {
    errors.area1 = "Area 1 is required.";
  }
  if (!values.matchedState) {
    errors.state = "Select a state.";
  }
  if (!values.matchedCity) {
    errors.city = "Select a city.";
  }

  return errors;
}

function Field({ id, label, error, children }) {
  return (
    <div className="co-field">
      <label className="co-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="co-field__error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default function CheckoutPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isPickup = searchParams.get("choice") === "pickup";
  const guestCheckout = isPickup || searchParams.get("choice") === "shipping";
  const quotedFee = Number(searchParams.get("fee"));
  const vendorShippingFee = !isPickup && Number.isFinite(quotedFee) && quotedFee >= 0 ? quotedFee : null;
  const checkoutProductId = Number(searchParams.get("product"));
  const checkoutQuantity = Math.max(1, Math.trunc(Number(searchParams.get("qty")) || 1));
  const checkoutInventoryId = String(searchParams.get("inventory") || "").trim();
  const checkoutVariantId = String(searchParams.get("variant") || "").trim();
  const fromWhatsApp = searchParams.get("src") === "wa";
  const checkoutLinkId = searchParams.get("cid") || "";
  const guestFromWhatsApp = fromWhatsApp || guestCheckout;
  const hasCheckoutProduct = Number.isFinite(checkoutProductId) && checkoutProductId > 0;
  const [items, setItems] = useState([]);
  const [shopDeliveries, setShopDeliveries] = useState([]);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [selectedDeliveryKey, setSelectedDeliveryKey] = useState("");
  const [cartLoading, setCartLoading] = useState(true);
  const [cartError, setCartError] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  const [linkExpired, setLinkExpired] = useState(false);
  const [linkChecking, setLinkChecking] = useState(fromWhatsApp);
  const [profileLoading, setProfileLoading] = useState(true);
  const [checkoutEmail, setCheckoutEmail] = useState("");
  const [fname, setFname] = useState("");
  const [lname, setLname] = useState("");
  const [phone, setPhone] = useState("");
  const [street, setStreet] = useState("");
  const [area1, setArea1] = useState("");
  const [area2, setArea2] = useState("");
  const [city, setCity] = useState("");
  const [zip, setZip] = useState("");
  const [addressState, setAddressState] = useState("");
  const addressApplied = useRef(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formSummaryError, setFormSummaryError] = useState("");
  const [walletAccount, setWalletAccount] = useState(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [accountCopied, setAccountCopied] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [liveBalance, setLiveBalance] = useState(0);
  const [paymentError, setPaymentError] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);
  const paymentReference = useRef("");

  const shopIdsKey = useMemo(() => {
    const ids = [...new Set(items.map((item) => parseShopId(item.shopId)).filter(Boolean))];
    ids.sort((a, b) => a - b);
    return ids.join(",");
  }, [items]);

  const cartShops = useMemo(() => {
    const qtyByShop = new Map();
    const nameByShop = new Map();
    for (const item of items) {
      const shopId = parseShopId(item.shopId);
      if (!shopId) continue;
      qtyByShop.set(shopId, (qtyByShop.get(shopId) || 0) + Math.max(1, Number(item.quantity) || 1));
      if (item.shopName && !nameByShop.has(shopId)) {
        nameByShop.set(shopId, String(item.shopName));
      }
    }
    return [...qtyByShop.entries()].map(([shopId, itemCount]) => ({
      shopId,
      itemCount,
      shopName: nameByShop.get(shopId) || `Shop ${shopId}`,
      delivery: shopDeliveries.find((row) => row.shopId === shopId) || null,
    }));
  }, [items, shopDeliveries]);

  const deliveryStates = useMemo(() => listAllDeliveryStates(cartShops), [cartShops]);

  const coverage = useMemo(
    () => (selectedDeliveryKey ? evaluateDeliveryState(cartShops, selectedDeliveryKey) : null),
    [cartShops, selectedDeliveryKey]
  );

  const selectedDelivery = coverage?.allSupported ? coverage.location : null;
  const shipping = isPickup
    ? 0
    : vendorShippingFee != null
      ? vendorShippingFee
      : selectedDelivery
        ? Number(estimateLocationShipping(selectedDelivery, items) ?? selectedDelivery.checkoutFee) || 0
        : 0;

  const totals = useMemo(() => {
    return items.reduce(
      (acc, row) => {
        const qty = Number(row.quantity) || 0;
        const price = Number(row.price) || 0;
        const compare = Number(row.compareAtPrice) || 0;
        const list = compare > price ? compare : price;
        acc.itemsTotal += list * qty;
        acc.discount += Math.max(0, list - price) * qty;
        acc.payable += price * qty;
        acc.units += qty;
        return acc;
      },
      { itemsTotal: 0, discount: 0, payable: 0, units: 0 }
    );
  }, [items]);

  const totalNaira = totals.payable + shipping;
  const amountKobo = Math.max(100, Math.round(totalNaira * 100));

  const fmt = (n) =>
    `₦${Number(n || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;

  const loadProfile = useCallback(async () => {
    setProfileLoading(true);
    try {
      const res = await fetch(AUTH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ role: "customer" }),
      });
      const result = await res.json().catch(() => ({}));
      if (res.ok && result.bool && result.data && typeof result.data === "object") {
        const email = typeof result.data.email === "string" ? result.data.email.trim() : "";
        const sessionName =
          typeof result.data.name === "string" ? result.data.name.trim() : "";
        const [first = "", ...rest] = sessionName.split(/\s+/);
        if (email) setCheckoutEmail((prev) => (prev.trim() ? prev : email));
        if (first) setFname((prev) => (prev.trim() ? prev : first));
        if (rest.length) setLname((prev) => (prev.trim() ? prev : rest.join(" ")));
      }
    } catch {
      /* keep email empty */
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const loadCheckoutProduct = useCallback(async () => {
    setCartError("");
    setAuthRequired(false);
    setCartLoading(true);
    try {
      const res = await fetch(`${API_BACKEND}/storefront/product/${checkoutProductId}`);
      const data = await res.json().catch(() => ({}));
      const product = data?.product;
      if (!res.ok || !product) {
        setItems([]);
        setCartError(typeof data.error === "string" ? data.error : "Could not load this product.");
        return;
      }
      const images = Array.isArray(product.images) ? product.images.map(String).filter(Boolean) : [];
      const thumbnail = images[0] || "";
      const variants = Array.isArray(product.variants) ? product.variants : [];
      const selectedVariant = variants.find((variant, index) => {
        const id = String(variant?.id ?? "");
        return checkoutVariantId === id
          || checkoutVariantId === `${id}:${index}`
          || (checkoutInventoryId && checkoutInventoryId === id && variants.length === 1);
      }) || (checkoutInventoryId
        ? variants.find((variant) => String(variant?.id ?? "") === checkoutInventoryId)
        : null);
      const stock = Number(selectedVariant?.stock ?? product.stock) || 0;
      const quantity = stock > 0 ? Math.min(checkoutQuantity, stock) : checkoutQuantity;
      const variantLabel = selectedVariant?.attributes && typeof selectedVariant.attributes === "object"
        ? Object.values(selectedVariant.attributes).map(String).filter(Boolean).join(" / ")
        : "";
      setItems([
        {
          id: String(product.id ?? checkoutProductId),
          productId: Number(product.id) || checkoutProductId,
          inventoryId: selectedVariant?.id != null
            ? Number(selectedVariant.id)
            : product.inventoryId != null
              ? Number(product.inventoryId)
              : null,
          name: variantLabel
            ? `${String(product.name || "Product")} (${variantLabel})`
            : String(product.name || "Product"),
          price: Number(selectedVariant?.price ?? product.price) || 0,
          compareAtPrice: 0,
          quantity,
          stock,
          shopId: Number(product.shop_id) || 0,
          shopSlug: typeof product.slug === "string" ? product.slug : "",
          shopName: typeof product.shopName === "string" ? product.shopName : "",
          images,
          thumbnail,
          thumbnailIsVideo: isVideoUrl(thumbnail),
        },
      ]);
    } catch {
      setItems([]);
      setCartError("Could not load this product.");
    } finally {
      setCartLoading(false);
    }
  }, [checkoutProductId, checkoutQuantity, checkoutInventoryId, checkoutVariantId]);

  const loadCart = useCallback(async () => {
    setCartError("");
    setAuthRequired(false);
    setCartLoading(true);
    try {
      const res = await fetch("/api/cart", {
        method: "GET",
        headers: buyerAuthHeaders(),
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setItems([]);
        setAuthRequired(true);
        return;
      }
      if (!res.ok) {
        setItems([]);
        setCartError(typeof data.error === "string" ? data.error : "Could not load your cart.");
        return;
      }
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch {
      setItems([]);
      setCartError("Could not load your cart.");
    } finally {
      setCartLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (document.querySelector("script[data-paystack-inline]")) return;
    const script = document.createElement("script");
    script.src = "https://js.paystack.co/v1/inline.js";
    script.async = true;
    script.setAttribute("data-paystack-inline", "true");
    document.body.appendChild(script);
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (hasCheckoutProduct) {
      void loadCheckoutProduct();
      return;
    }
    void loadCart();
  }, [hasCheckoutProduct, loadCheckoutProduct, loadCart]);

  useEffect(() => {
    const ids = shopIdsKey ? shopIdsKey.split(",").map((id) => Number(id)) : [];
    if (!ids.length) {
      setShopDeliveries([]);
      setDeliveryLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setDeliveryLoading(true);
      const next = [];
      await Promise.all(
        ids.map(async (shopId) => {
          try {
            const res = await fetch(`${API_BACKEND}/storefront/delivery/${shopId}`);
            const data = await res.json().catch(() => null);
            if (!res.ok) return;
            const normalized = normalizeShopDelivery(data);
            if (normalized) next.push(normalized);
          } catch {
            /* shop without delivery zones */
          }
        })
      );
      if (!cancelled) {
        setShopDeliveries(next);
        setDeliveryLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shopIdsKey]);

  useEffect(() => {
    if (!fromWhatsApp) {
      setLinkChecking(false);
      return undefined;
    }
    if (!/^[a-f0-9]{32}$/.test(checkoutLinkId)) {
      setLinkExpired(true);
      setLinkChecking(false);
      return undefined;
    }
    let cancelled = false;
    setLinkChecking(true);
    fetch(`${API_BACKEND}/l/checkout-link/${encodeURIComponent(checkoutLinkId)}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.status === 410 || body.expired || !res.ok || body.ok === false) setLinkExpired(true);
      })
      .catch(() => {
        if (!cancelled) setLinkExpired(true);
      })
      .finally(() => {
        if (!cancelled) setLinkChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fromWhatsApp, checkoutLinkId]);

  useEffect(() => {
    const token = String(searchParams.get("wa") || "").trim();
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BACKEND}/l/checkout/${encodeURIComponent(token)}`);
        const data = await res.json().catch(() => null);
        if (cancelled || !res.ok || !data?.ok) return;
        const first = String(data.fname || "").trim();
        const last = String(data.lname || "").trim();
        const email = String(data.email || "").trim();
        const buyerPhone = String(data.phone || "").trim();
        if (first) setFname(first);
        if (last) setLname(last);
        if (email) setCheckoutEmail(email);
        if (buyerPhone) setPhone(buyerPhone);
      } catch {
        /* checkout can still be completed manually */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  useEffect(() => {
    if (isPickup || addressApplied.current) return;
    const raw = searchParams.get("address");
    if (!raw) return;
    addressApplied.current = true;
    let row = {};
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") row = parsed;
    } catch {
      row = { street: raw };
    }
    const text = (value) => String(value || "").trim();
    const streetValue = text(row.address_line_1 || row.street || row.street_address || row.address);
    const line2Value = text(row.address_line_2 || row.area_1 || row.area1 || row.line2);
    const line3Value = text(row.address_line_3 || row.area_2 || row.area2 || row.line3);
    const stateValue = matchNgState(row.state);
    const cityValue = stateValue ? matchCity(stateValue, row.city) : "";
    const zipValue = text(row.zip || row.zipcode);
    const name = text(row.name || row.recipient_name);
    const [first = "", ...rest] = name.split(/\s+/).filter(Boolean);
    if (streetValue) setStreet((prev) => (prev.trim() ? prev : streetValue));
    if (line2Value && line2Value !== "-") setArea1((prev) => (prev.trim() ? prev : line2Value));
    if (line3Value && line3Value !== "-") setArea2((prev) => (prev.trim() ? prev : line3Value));
    if (zipValue) setZip((prev) => (prev.trim() ? prev : zipValue));
    if (stateValue) setAddressState((prev) => (prev.trim() ? prev : stateValue));
    if (cityValue) setCity((prev) => (prev.trim() ? prev : cityValue));
    if (first) setFname((prev) => (prev.trim() ? prev : first));
    if (rest.length) setLname((prev) => (prev.trim() ? prev : rest.join(" ")));
  }, [isPickup, searchParams]);

  useEffect(() => {
    if (!addressState || deliveryStates.length === 0) return;
    const wanted = addressState.trim().toLowerCase();
    const match = deliveryStates.find((loc) => {
      const name = String(loc.name || "").trim().toLowerCase();
      const key = String(loc.key || "").trim().toLowerCase();
      return key === wanted || name === wanted || name.replace(/\s+state$/i, "") === wanted.replace(/\s+state$/i, "");
    });
    if (match) setSelectedDeliveryKey(match.key);
  }, [addressState, deliveryStates]);

  useEffect(() => {
    if (!selectedDeliveryKey) return;
    if (deliveryStates.length === 0) return;
    if (!deliveryStates.some((loc) => loc.key === selectedDeliveryKey)) {
      setSelectedDeliveryKey("");
    }
  }, [deliveryStates, selectedDeliveryKey]);

  const onSuccess = (reference) => {
    console.log(reference);
  };

  const onClose = () => {
    console.log("closed");
  };

  const clearFieldError = (key) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setFormSummaryError("");
  };

  const handlePayClick = async () => {
    setFormSummaryError("");
    if (totalNaira <= 0) return;

    const values = {
      fname,
      lname,
      checkoutEmail,
      phone,
      street,
      area1,
      city,
      matchedState: matchNgState(addressState),
      matchedCity: matchCity(matchNgState(addressState), city),
    };
    const errors = validateCheckoutFields(values, isPickup);
    if (!isPickup && vendorShippingFee == null) {
      if (!selectedDeliveryKey) {
        errors.delivery = "Select a delivery state.";
      } else if (coverage && !coverage.allSupported) {
        errors.delivery = "Not all shops in this order ship to the selected state.";
      } else if (!deliveryLoading && items.length > 0 && deliveryStates.length === 0) {
        errors.delivery = "Vendors in this cart have not set delivery states yet.";
      }
    }
    setFieldErrors(errors);

    const firstKeys = [
      "fname",
      "lname",
      "checkoutEmail",
      "phone",
      "street",
      "area1",
      "state",
      "city",
    ];
    const firstInvalid = firstKeys.find((k) => errors[k]) || (errors.delivery ? "delivery" : "");
    if (firstInvalid) {
      setFormSummaryError("Please complete all fields correctly before paying.");
      const idMap = {
        fname: "co-fname",
        lname: "co-lname",
        checkoutEmail: "co-email",
        phone: "co-phone",
        street: "co-street",
        area1: "co-area-1",
        city: "co-city",
        state: "co-state",
        delivery: "co-state",
      };
      requestAnimationFrame(() => {
        document.getElementById(idMap[firstInvalid])?.focus();
      });
      return;
    }

    if (typeof window === "undefined") return;
    setWalletLoading(true);
    try {
      const res = await fetch(`${API_BACKEND}/buyer/checkout/wallet`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fname: fname.trim(),
          lname: lname.trim(),
          email: checkoutEmail.trim(),
          phone: phone.trim(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.wallet?.accountNumber) {
        setFormSummaryError(body.error || "Could not open the payment account.");
        return;
      }
      const goods = totals.payable;
      const due = goods + shipping + escrowNaira(goods);
      const line = items[0] || {};
      setPaymentError("");
      setPaymentConfirmed(false);
      paymentReference.current = `wallet_web_${Date.now()}`;
      setLiveBalance(Number(body.wallet.balanceNaira) || 0);
      setWalletAccount({
        bankName: body.wallet.bankName,
        accountName: body.wallet.accountName,
        accountNumber: body.wallet.accountNumber,
        created: Boolean(body.wallet.created),
        amount: due,
        goods,
        shipping,
        balanceNaira: Number(body.wallet.balanceNaira) || 0,
        email: checkoutEmail.trim(),
        phone: phone.trim(),
        productId: line.productId,
        productName: line.name || "Order",
        shopId: line.shopId,
        quantity: Number(line.quantity) || 1,
        unitPrice: Number(line.price) || 0,
      });
    } catch {
      setFormSummaryError("Could not open the payment account.");
    } finally {
      setWalletLoading(false);
    }
  };

  useEffect(() => {
    if (!walletAccount || paymentConfirmed) return;
    const orderTotal = Number(walletAccount.amount) || 0;
    let cancelled = false;
    let closed = false;
    const applyBalance = (balance) => {
      if (cancelled || closed || !Number.isFinite(balance)) return;
      setLiveBalance(balance);
      if (balance + 0.5 < orderTotal) {
        setPlacingOrder(false);
        return;
      }
      closed = true;
      setPlacingOrder(true);
      void (async () => {
        try {
          const qty = Number(walletAccount.quantity) || 1;
          const unitPrice = Number(walletAccount.unitPrice) || 0;
          const res = await fetch(`${API_BACKEND}/buyer/checkout/wallet/complete`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: walletAccount.email,
              phone: walletAccount.phone,
              reference: paymentReference.current,
              cid: checkoutLinkId,
              tax: 0,
              shipping_address: isPickup
                ? { fulfillment: "pickup", label: "Pickup at vendor", state: "", city: "", street_address: "" }
                : {
                    fulfillment: "delivery",
                    state: matchNgState(addressState) || addressState.trim(),
                    city: city.trim(),
                    street_address: street.trim(),
                    area_1: area1.trim(),
                    area_2: area2.trim(),
                    zipcode: zip.trim(),
                  },
              orders: [
                {
                  shop_id: String(walletAccount.shopId || ""),
                  shipping_fee: isPickup ? 0 : Number(walletAccount.shipping) || 0,
                  shipping_fee_fixed: isPickup || vendorShippingFee != null,
                  shipping_method: isPickup ? "pickup" : `vendor_delivery:${addressState.trim() || selectedDelivery?.name || ""}`,
                  subtotal: unitPrice * qty,
                  items: [
                    {
                      item_id: String(walletAccount.productId || ""),
                      unit: qty,
                      unit_price: unitPrice,
                      total: unitPrice * qty,
                    },
                  ],
                },
              ],
            }),
          });
          const body = await res.json().catch(() => ({}));
          if (cancelled) return;
          if (!res.ok || body.success === false) {
            closed = false;
            setPlacingOrder(false);
            setPaymentError(body.error || "Payment was received, but the order could not be placed.");
            return;
          }
          const reference = body.reference || paymentReference.current;
          const params = new URLSearchParams({
            reference: String(reference),
            amount: String(orderTotal),
            product: String(walletAccount.productName || "Order"),
          });
          const openedFromWhatsApp = fromWhatsApp
            || (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("src") === "wa");
          if (openedFromWhatsApp) params.set("src", "wa");
          if (openedFromWhatsApp && checkoutLinkId) {
            await fetch(`${API_BACKEND}/l/checkout-link/${encodeURIComponent(checkoutLinkId)}/consume`, {
              method: "POST",
            }).catch(() => {});
          }
          router.push(`/checkouts/success?${params.toString()}`);
        } catch {
          if (!cancelled) {
            closed = false;
            setPlacingOrder(false);
            setPaymentError("Payment was received, but the order could not be placed.");
          }
        }
      })();
    };
    const pull = async () => {
      try {
        const res = await fetch(`${API_BACKEND}/buyer/checkout/wallet/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: walletAccount.email, phone: walletAccount.phone }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) applyBalance(Number(body.balanceNaira));
      } catch {
        /* keep the last balance on screen */
      }
    };
    void pull();
    const timer = window.setInterval(() => {
      void pull();
    }, 4000);
    let unsubscribe = () => {};
    subscribeWalletCredited("customer", () => {
      setPlacingOrder(true);
      void pull();
    }).then((off) => {
      if (cancelled) off();
      else unsubscribe = off;
    });
    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [walletAccount, paymentConfirmed, fromWhatsApp, checkoutLinkId]);

  const shippingLabel = isPickup
    ? "Pickup"
    : vendorShippingFee != null
      ? shipping === 0
        ? "FREE"
        : fmt(shipping)
      : !selectedDeliveryKey
        ? "Select state"
        : coverage && !coverage.allSupported
          ? "Unavailable"
          : shipping === 0
            ? "FREE"
            : fmt(shipping);

  return (
    <div className={`co-shell${fromWhatsApp ? " co-shell--whatsapp" : ""}`}>
      <div className="buyer-head">
        <CustomerHeader locked={fromWhatsApp} />
      </div>
      <div className="co-page">
        <div className="co-safe" role="note">
          <IoLockClosed size={14} />
          15-day no update refund
        </div>
        {fromWhatsApp ? null : (
          <nav className="co-crumb" aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            <span>›</span>
            <span>Checkout</span>
          </nav>
        )}

        {/* <PageH1 className="page-h1--compact">
          Secure checkout
        </PageH1> */}

        {linkChecking ? (
          <div className="co-status co-status--loader" role="status" aria-label="Loading">
            <span
              className="site-process-loader__spinner"
              style={{ borderColor: "#ededed", borderTopColor: "#00926e" }}
            />
          </div>
        ) : linkExpired ? (
          <p className="co-status" role="status">
            This link is expired.
          </p>
        ) : cartLoading || profileLoading ? (
          <div className="co-status co-status--loader" role="status" aria-label="Loading">
            <span
              className="site-process-loader__spinner"
              style={{ borderColor: "#ededed", borderTopColor: "#00926e" }}
            />
          </div>
        ) : authRequired && !guestFromWhatsApp ? (
          <p className="co-status" role="status">
            Sign in to continue checkout.
          </p>
        ) : (
          <div className="co-layout">
            <div className="co-main">
              <div className="co-ship">
                <span>
                  <IoCheckmarkCircle size={18} />
                  Free shipping special for you
                </span>
                <small>Limited-time offer</small>
              </div>

              {formSummaryError ? (
                <p className="co-field__error co-field__error--summary" role="alert">
                  {formSummaryError}
                </p>
              ) : null}

              <section className="co-panel" aria-labelledby="co-address-title">
                <div className="co-panel__head">
                  <h2 id="co-address-title">Personal details</h2>
                </div>
                <div className="co-name-row">
                  <Field id="co-fname" label="First name" error={fieldErrors.fname}>
                    <input
                      id="co-fname"
                      className={`co-input${fieldErrors.fname ? " co-input--error" : ""}`}
                      placeholder="Jane"
                      autoComplete="given-name"
                      value={fname}
                      onChange={(e) => {
                        setFname(e.target.value);
                        clearFieldError("fname");
                      }}
                      aria-invalid={Boolean(fieldErrors.fname)}
                    />
                  </Field>
                  <Field id="co-lname" label="Last name" error={fieldErrors.lname}>
                    <input
                      id="co-lname"
                      className={`co-input${fieldErrors.lname ? " co-input--error" : ""}`}
                      placeholder="Doe"
                      autoComplete="family-name"
                      value={lname}
                      onChange={(e) => {
                        setLname(e.target.value);
                        clearFieldError("lname");
                      }}
                      aria-invalid={Boolean(fieldErrors.lname)}
                    />
                  </Field>
                </div>
                <div className="co-row">
                  <Field id="co-email" label="Email" error={fieldErrors.checkoutEmail}>
                    <input
                      id="co-email"
                      type="email"
                      className={`co-input${fieldErrors.checkoutEmail ? " co-input--error" : ""}`}
                      placeholder="you@example.com"
                      autoComplete="email"
                      value={checkoutEmail}
                      onChange={(e) => {
                        setCheckoutEmail(e.target.value);
                        clearFieldError("checkoutEmail");
                      }}
                      aria-invalid={Boolean(fieldErrors.checkoutEmail)}
                    />
                  </Field>
                  <Field id="co-phone" label="Phone" error={fieldErrors.phone}>
                    <input
                      id="co-phone"
                      type="tel"
                      className={`co-input${fieldErrors.phone ? " co-input--error" : ""}`}
                      placeholder="+234 …"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        clearFieldError("phone");
                      }}
                      aria-invalid={Boolean(fieldErrors.phone)}
                    />
                  </Field>
                </div>
                {isPickup ? null : (
                  <>
                    <div className="co-demarcation" role="separator" />
                    <div className="co-panel__head">
                      <h2 id="co-shipping-title">Shipping address</h2>
                    </div>
                    <Field id="co-street" label="Street address" error={fieldErrors.street}>
                      <input
                        id="co-street"
                        className={`co-input${fieldErrors.street ? " co-input--error" : ""}`}
                        placeholder="123 Main Street"
                        autoComplete="address-line1"
                        value={street}
                        onChange={(e) => {
                          setStreet(e.target.value);
                          clearFieldError("street");
                        }}
                        aria-invalid={Boolean(fieldErrors.street)}
                      />
                    </Field>
                    <Field id="co-area-1" label="Area 1 (e.g: Junction/Landmark)" error={fieldErrors.area1}>
                      <input
                        id="co-area-1"
                        className={`co-input${fieldErrors.area1 ? " co-input--error" : ""}`}
                        placeholder="Estate, landmark, or nearest bus stop"
                        value={area1}
                        onChange={(e) => {
                          setArea1(e.target.value);
                          clearFieldError("area1");
                        }}
                        aria-invalid={Boolean(fieldErrors.area1)}
                      />
                    </Field>
                    <Field id="co-area-2" label="Area 2 (optional)">
                      <input
                        id="co-area-2"
                        className="co-input"
                        placeholder="Extra landmark or direction"
                        value={area2}
                        onChange={(e) => setArea2(e.target.value)}
                      />
                    </Field>
                    <Field id="co-state" label="State" error={fieldErrors.state || fieldErrors.delivery}>
                      <select
                        id="co-state"
                        className={`co-input${fieldErrors.state || fieldErrors.delivery ? " co-input--error" : ""}`}
                        value={matchNgState(addressState)}
                        onChange={(e) => {
                          const next = e.target.value;
                          setAddressState(next);  
                          setCity((current) => (matchCity(next, current) ? current : ""));
                          clearFieldError("state");
                          clearFieldError("delivery");
                        }}
                        aria-invalid={Boolean(fieldErrors.state || fieldErrors.delivery)}
                      >
                        <option value="">Select a state</option>
                        {ngStates.map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </Field>
                    <Field id="co-city" label="City" error={fieldErrors.city}>
                      <select
                        id="co-city"
                        className={`co-input${fieldErrors.city ? " co-input--error" : ""}`}
                        value={matchCity(matchNgState(addressState), city)}
                        disabled={!matchNgState(addressState)}
                        onChange={(e) => {
                          setCity(e.target.value);
                          clearFieldError("city");
                        }}
                        aria-invalid={Boolean(fieldErrors.city)}
                      >
                        <option value="">
                          {matchNgState(addressState) ? "Select a city" : "Select a state first"}
                        </option>
                        {citiesForState(matchNgState(addressState)).map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </Field>
                    <Field id="co-zip" label="ZIP / Postal code (optional)">
                      <input
                        id="co-zip"
                        className="co-input"
                        placeholder="101241"
                        value={zip}
                        onChange={(e) => setZip(e.target.value)}
                      />
                    </Field>
                    {vendorShippingFee != null ? null : coverage ? (
                      <p
                        className={`co-coverage${coverage.allSupported ? " is-ok" : " is-warn"}`}
                        role="status"
                      > 
                        {coverage.allSupported
                          ? `All shops in this order ship to ${coverage.name}.`
                          : `Not all shops ship to ${coverage.name}. These shops do not deliver there: ${coverage.unsupported.join(", ")}.`}
                      </p>    
                    ) : (
                      <p className="co-delivery-hint">
                        Enter the state so we can confirm the shops in this order deliver there.
                      </p>
                    )}
                  </>
                )}
              </section>

              {/* <section className="co-items" aria-labelledby="co-items-title">
                <div className="co-panel__head">
                  <h2 id="co-items-title">Item details ({totals.units})</h2>
                  <Link href="/cart/items">View all ›</Link>
                </div>
                {cartError ? (
                  <p className="co-status" role="alert">
                    {cartError}
                  </p>
                ) : null}
                {!cartError && items.length === 0 ? (
                  <p className="co-status">Your cart is empty.</p>
                ) : null}
                <div className="co-items__rail">
                  {items.map((item) => {
                    const unit = Number(item.price) || 0;
                    const compare = Number(item.compareAtPrice) || 0;
                    const thumb =
                      item.thumbnail ||
                      (Array.isArray(item.images) && item.images[0] ? item.images[0] : "");
                    const href = item.productId ? `/${item.productId}` : "/cart/items";
                    return (
                      <Link key={String(item.id)} href={href} className="co-item">
                        <div className="co-item__thumb">
                          {thumb && (item.thumbnailIsVideo || isVideoUrl(thumb)) ? (
                            <video src={thumb} muted loop playsInline autoPlay preload="metadata" />
                          ) : thumb ? (
                            <Image src={thumb} alt="" unoptimized width={400} height={400} />
                          ) : null}
                        </div>
                        <p className="co-item__was">
                          {compare > unit ? <s>{fmt(compare)}</s> : null}
                        </p>
                        <p className="co-item__now">{fmt(unit)}</p>
                      </Link>
                    );
                  })}
                </div>
              </section> */}
            </div>

            <aside className="co-summary" aria-label="Order summary">
              <h2>Order summary</h2>
              {cartError ? (
                <p className="co-status" role="alert">{cartError}</p>
              ) : null}
              {items[0]?.name ? (
                <p className="co-status">{items[0].name}</p>
              ) : null}
              <dl>
                <div>
                  <dt>Item(s) total:</dt>
                  <dd>{fmt(totals.itemsTotal)}</dd>
                </div>
                {totals.discount > 0 ? (
                  <div>
                    <dt>Item(s) discount:</dt>
                    <dd className="is-off">-{fmt(totals.discount)}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Subtotal:</dt>
                  <dd>{fmt(totals.payable)}</dd>
                </div>
                <div>
                  <dt>Shipping:</dt>
                  <dd className={selectedDelivery && shipping === 0 ? "is-free" : ""}>
                    {shippingLabel}
                  </dd>
                </div>
              </dl>
              <div className="co-summary__total">
                <span>Order total:</span>
                <strong>{fmt(totalNaira)}</strong>
              </div>
              <p className="co-summary__legal">
                By submitting your order, you agree to our Terms of Use and acknowledge that you have read our Privacy Policy.
              </p>
              <div className="co-cta-bar">
                <p className="co-summary__lock">
                  <IoLockClosed size={14} />
                  You will not be charged until you review this order.
                </p>
                <button
                  onClick={handlePayClick}
                  type="button"
                  className="co-cta"
                  disabled={items.length === 0 || totalNaira <= 0 || (!isPickup && vendorShippingFee == null && !selectedDelivery) || walletLoading}
                >
                  {walletLoading ? "Opening account…" : "Checkout Now"}
                </button>
              </div>
            </aside>
          </div>
        )}
      </div>
      {walletAccount ? ( 
        <div className="co-modal" role="dialog" aria-modal="true" aria-labelledby="co-wallet-title" style={{ top: "0", left: "0", height: "100%", width: "100%"}}>
          <div className="co-modal__card">
            <h2 id="co-wallet-title">
              Transfer to your <span>wallet</span>
            </h2>
            <p className="co-modal__lead">
              {paymentConfirmed
                ? "Payment received. The order is confirmed."
                : "Transfer this amount to your wallet. Payment is completed automatically once the top-up arrives."}
            </p>
            <div className="co-modal__sheet">
              <div className="co-modal__row">
                <span>Bank</span>
                <strong>{walletAccount?.bankName}</strong>
              </div>
              <div className="co-modal__row">
                <span>Account name</span>
                <strong>{walletAccount?.accountName}</strong>
              </div>
              <div className="co-modal__row">
                <span>Account number</span>
                <strong className="is-accent co-modal__copy">
                  {walletAccount?.accountNumber}
                  <button
                    type="button"
                    className="co-modal__copy-btn"
                    onClick={() => {
                      const text = String(walletAccount.accountNumber || "").replace(/\D/g, "");
                      if (!text || !navigator?.clipboard?.writeText) return;
                      void navigator.clipboard.writeText(text).then(() => {
                        setAccountCopied(true);
                        window.setTimeout(() => setAccountCopied(false), 1600);
                      });
                    }}
                  >
                    {accountCopied ? "Copied" : "Copy"}
                  </button>
                </strong>
              </div>
              <div className="co-modal__row">
                <span>Order total</span>
                <strong>{fmt(walletAccount?.amount)}</strong>
              </div>
              <div className="co-modal__row">
                <span>Wallet balance</span>
                <strong>{fmt(liveBalance)}</strong>
              </div>
              <div className="co-modal__row">
                <span>Still needed</span>
                <strong>{fmt(Math.max(0, Number(walletAccount?.amount) - liveBalance))}</strong>
              </div>
              <hr />
              <div className="co-modal__row co-modal__row--total">
                <span>Amount to transfer</span>
                <strong>{fmt(minimumBankTransfer(Math.max(0, Number(walletAccount?.amount) - liveBalance)))}</strong>
              </div>
            </div>
            <p className="co-modal__note">
              {paymentError
                ? paymentError
                : "Wallet balance updates as soon as the transfer is confirmed. The order is placed automatically."}
            </p>
            <div className="co-modal__actions co-modal__actions--single">
              <button
                type="button"
                className="co-modal__confirm"
                onClick={() => {
                  const text = String(walletAccount.accountNumber || "").replace(/\D/g, "");
                  if (text && navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(text).then(() => {
                      setAccountCopied(true);
                      window.setTimeout(() => setAccountCopied(false), 1600);
                    });
                  }
                }}
              >
                {accountCopied ? "Copied" : "Copy account number"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {placingOrder ? (
        <div className="co-backdrop" role="status" aria-live="polite" aria-label="Processing your order" style={{ top: "0", left: "0", height: "100%", width: "100%"}}>
          <div className="co-backdrop__card">
            <span className="site-process-loader__spinner site-process-loader__spinner--brand" />
            <p>Processing your order</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
