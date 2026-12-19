import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { parseBulkTiers, unitPriceForBulk } from '../../utils/bulkPricing';
import { postChatInvoicePaid } from '../../utils/chatInvoicePaid';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useProfile } from '../../context/ProfileContext';
import { fetchBuyerCart, fetchBuyerCartProductShopId, createUnpaidCheckoutOrder, completeCheckoutOrder, fetchEscrowFee, fetchPromotion } from '../../api/buyer';
import { fetchWallet } from '../../api/user';
import { getStorefrontProduct, getStorefrontShopDelivery } from '../../api/storefront';
import { normalizeStorefrontProductDetail } from '../../utils/storefrontProductNormalize';
import { getProductImageUri } from '../../utils/productImageUtils';
import { formatNaira } from '../../utils/formatNaira';
import WalletProcessingOverlay from '../../components/WalletProcessingOverlay';
import { ProductCardMedia } from '../../components/ProductCardMedia';
import { reverseGeocodeToPlace } from '../../utils/deviceLocation';
import { useLocationLookup } from '../../hooks/useLocationLookup';
import SelectDeliveryLocationModal from '../../components/SelectDeliveryLocationModal';
import {
  computeMultiItemShippingFee,
  mergeCheckoutDeliveryLocations,
  normalizeShopDelivery,
  parseShopId,
} from '../../utils/vendorDelivery';
import zones from '../../json/zones.json';

/** @param {string} raw */
function matchNgState(raw) {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+state$/, '')
    .replace(/\s+/g, ' ');
  if (!value) return '';
  if (value === 'fct' || value === 'abuja' || value === 'federal capital territory') {
    return zones.find((zone) => zone.name === 'FCT')?.name ?? '';
  }
  return zones.find((zone) => zone.name.toLowerCase() === value)?.name ?? '';
}

/** @param {string} stateName */
function citiesForState(stateName) {
  return zones.find((zone) => zone.name === stateName)?.cities ?? [];
}

/**
 * @param {string} stateName
 * @param {string} raw
 */
function matchCity(stateName, raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return '';
  return citiesForState(stateName).find((city) => city.toLowerCase() === value) ?? '';
}

/** @param {string} stateName @param {string[]} candidates */
function matchCityLoose(stateName, candidates) {
  const cities = citiesForState(stateName);
  const values = candidates.map((item) => String(item ?? '').trim().toLowerCase()).filter(Boolean);
  for (const value of values) {
    const exact = cities.find((city) => city.toLowerCase() === value);
    if (exact) return exact;
  }
  for (const value of values) {
    const close = cities.find((city) => {
      const name = city.toLowerCase();
      return name.includes(value) || value.includes(name);
    });
    if (close) return close;
  }
  return '';
}

const PRIMARY = '#00926e';
const BRAND = '#0D4F3C';
const PAGE_BG = '#F2F2F3';
const CARD_BG = '#FFFFFF';
const BORDER = '#E0E0E0';
const MUTED = '#757575';
const ERROR = '#C62828';
const ERROR_BG = '#FFEBEE';
const PALE_GREEN = '#EEF6F2';

/**
 * @param {string} email
 */
function isValidEmail(email) {
  const t = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);
}

/**
 * @param {string} phone
 */
function isValidPhone(phone) {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10;
}

/**
 * @param {string} street
 */
function isValidStreet(street) {
  return street.trim().length >= 2;
}

/**
 * @param {unknown} row
 * @param {number} index
 */
function normalizeCheckoutLine(row, index = 0) {
  if (!row || typeof row !== 'object') return null;
  const r = /** @type {Record<string, unknown>} */ (row);
  const keyRaw = r.key ?? r.id;
  const key = (typeof keyRaw === 'string' || typeof keyRaw === 'number' ? String(keyRaw) : '').trim() || `line-${index}`;
  const title = String(r.title ?? r.itemTitle ?? 'Item').trim() || 'Item';
  const unitPrice = Number(r.unitPrice ?? r.itemAmount ?? r.unit) || 0;
  const qty = Math.max(1, Math.min(99, Number(r.qty) || 1));
  const image = typeof r.image === 'string' ? r.image.trim() : '';
  const cartItemId = Number(r.cartItemId);
  const inventoryId = Number(r.inventoryId ?? r.inventory_id);
  const productIdRaw = r.productId ?? r.product_id;
  const productId = Number(productIdRaw);
  const shop_id = parseShopId(r.shop_id ?? r.shopId);
  const variantFromLabel = typeof r.variantLabel === 'string' ? r.variantLabel.trim() : '';
  const variantFromSku = r.sku != null && String(r.sku).trim() ? String(r.sku).trim() : '';
  const variantLabel = variantFromLabel || variantFromSku;
  return {
    key,
    title,
    image,
    unitPrice,
    baseUnitPrice: Number(r.listPrice ?? r.baseUnitPrice) || undefined,
    qty,
    shop_id,
    variantLabel,
    cartItemId: Number.isFinite(cartItemId) && cartItemId > 0 ? cartItemId : undefined,
    inventoryId: Number.isFinite(inventoryId) && inventoryId > 0 ? inventoryId : undefined,
    productId: Number.isFinite(productId) && productId > 0 ? productId : undefined,
  };
}

/** @param {{ lines: Array<{ key: string; title: string; image: string; unitPrice: number; qty: number; variantLabel: string }>; styles: object }} p */
function OrderLinesList({ lines, styles: S, onChangeQty }) {
  return (
    <>
      {lines.map((line, idx) => {
        const lineTotal = line.unitPrice * line.qty;
        const last = idx === lines.length - 1;
        return (
          <View key={`${line.key}-${idx}`} style={[S.orderLine, last ? S.orderLineLast : null]}>
            <ProductCardMedia uri={line.image} style={S.orderThumb} />
            <View style={S.orderLineBody}>
              <Text style={S.orderTitle} numberOfLines={2}>
                {line.title}
              </Text>
              {line.variantLabel ? (
                <Text style={S.orderVariant} numberOfLines={1}>
                  {line.variantLabel}
                </Text>
              ) : null}
              <Text style={S.orderMeta}>
                {formatNaira(line.unitPrice)} × {line.qty}
              </Text>
              {line.baseUnitPrice && line.unitPrice < line.baseUnitPrice ? (
                <Text style={S.bulkAppliedNote}>
                  Bulk discount applied (was {formatNaira(line.baseUnitPrice)} each)
                </Text>
              ) : null}
              {onChangeQty ? (
                <View style={S.qtyStepper}>
                  <Pressable
                    onPress={() => onChangeQty(line.key, line.qty - 1)}
                    disabled={line.qty <= 1}
                    hitSlop={8}
                    style={[S.qtyBtn, line.qty <= 1 && S.qtyBtnDisabled]}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease quantity"
                  >
                    <Icon name="remove" size={16} color="#111" />
                  </Pressable>
                  <Text style={S.qtyValue}>{line.qty}</Text>
                  <Pressable
                    onPress={() => onChangeQty(line.key, line.qty + 1)}
                    disabled={line.qty >= 99}
                    hitSlop={8}
                    style={[S.qtyBtn, line.qty >= 99 && S.qtyBtnDisabled]}
                    accessibilityRole="button"
                    accessibilityLabel="Increase quantity"
                  >
                    <Icon name="add" size={16} color="#111" />
                  </Pressable>
                </View>
              ) : null}
            </View>
            <Text style={S.orderLineTotal}>{formatNaira(lineTotal)}</Text>
          </View>
        );
      })}
    </>
  );
}

/**
 * @param {{ navigation: import('@react-navigation/native').NavigationProp<Record<string, object | undefined>> }} props
 */
export default function CartCheckoutScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { user } = useProfile();
  const route = useRoute();
  const isChatInvoice = String(route.params?.checkoutSource ?? '') === 'chat_invoice';
  const invoiceShippingFee = Number(route.params?.invoiceShipping);
  const chatRoomIdParam = String(route.params?.chatRoomId ?? route.params?.returnChat?.chat?.roomId ?? '');
  const invoiceMessageIdParam = route.params?.invoiceMessageId ? String(route.params.invoiceMessageId) : '';
  const chatInvoicePaid = useMemo(
    () => (isChatInvoice
      ? { roomId: chatRoomIdParam, invoiceMessageId: invoiceMessageIdParam || undefined }
      : null),
    [isChatInvoice, chatRoomIdParam, invoiceMessageIdParam],
  );
  const invoiceShippingAddress = useMemo(() => {
    const raw = route.params?.invoiceShippingAddress;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return /** @type {Record<string, unknown>} */ (raw);
    }
    if (typeof raw === 'string' && raw.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return /** @type {Record<string, unknown>} */ (parsed);
        }
      } catch {
        return null;
      }
    }
    return null;
  }, [route.params?.invoiceShippingAddress]);

  const [cartLoading, setCartLoading] = useState(true);
  const [checkoutLines, setCheckoutLines] = useState(
    /** @type {Array<{ key: string; title: string; image: string; unitPrice: number; qty: number; variantLabel: string; shop_id?: number | null; cartItemId?: number; inventoryId?: number; productId?: number }>} */([]),
  );

  /** productId -> bulk tiers; catalog list price is the base, a tier only applies at its min quantity. */
  const [bulkTiersByProduct, setBulkTiersByProduct] = useState(
    /** @type {Record<string, Array<{ minQuantity: number; totalPrice: number }>>} */ ({}),
  );
  const [listPriceByProduct, setListPriceByProduct] = useState(
    /** @type {Record<string, number>} */ ({}),
  );
  const invoiceProductIds = useMemo(
    () => (isChatInvoice
      ? [...new Set(checkoutLines.map((line) => line.productId).filter((id) => Number(id) > 0))].join(',')
      : ''),
    [isChatInvoice, checkoutLines],
  );
  useEffect(() => {
    if (!invoiceProductIds) return undefined;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        invoiceProductIds.split(',').map(async (id) => {
          try {
            const data = await getStorefrontProduct(Number(id));
            const detail = normalizeStorefrontProductDetail(data) ?? data;
            const tiers = parseBulkTiers(detail?.bulkDiscount ?? data?.bulkDiscount ?? data?.product?.bulkDiscount);
            const list = Number(detail?.price ?? data?.price);
            return [id, { tiers, list: Number.isFinite(list) && list > 0 ? list : 0 }];
          } catch {
            return [id, { tiers: [], list: 0 }];
          }
        }),
      );
      if (!cancelled) {
        setBulkTiersByProduct(Object.fromEntries(entries.map(([id, v]) => [id, v.tiers])));
        setListPriceByProduct(Object.fromEntries(entries.map(([id, v]) => [id, v.list])));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [invoiceProductIds]);

  const priceLine = useCallback((line, qty) => {
    const pid = String(line.productId ?? '');
    const catalog = Number(listPriceByProduct[pid]);
    const listed = Number(line.baseUnitPrice);
    const base = Number.isFinite(catalog) && catalog > 0
      ? catalog
      : Number.isFinite(listed) && listed > 0
        ? listed
        : Number(line.unitPrice) || 0;
    const tiers = bulkTiersByProduct[pid] ?? [];
    const bulkUnit = unitPriceForBulk(base, tiers, qty);
    return { ...line, qty, baseUnitPrice: base, unitPrice: bulkUnit };
  }, [bulkTiersByProduct, listPriceByProduct]);

  useEffect(() => {
    if (!isChatInvoice || (!Object.keys(bulkTiersByProduct).length && !Object.keys(listPriceByProduct).length)) return;
    setCheckoutLines((prev) => prev.map((line) => priceLine(line, line.qty)));
  }, [isChatInvoice, bulkTiersByProduct, listPriceByProduct, priceLine]);

  const onChangeLineQty = useCallback((key, nextQty) => {
    const qty = Math.max(1, Math.min(99, Math.round(Number(nextQty) || 1)));
    setCheckoutLines((prev) => prev.map((line) => (line.key === key ? priceLine(line, qty) : line)));
  }, [priceLine]);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  /** Invoice checkout (chat or Invoice tab): address was priced with the invoice and cannot change here. */
  const addressLocked = isChatInvoice;
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [zip, setZip] = useState('');
  const [area1, setArea1] = useState('');
  const [area2, setArea2] = useState('');
  const [country, setCountry] = useState('');
  const [statePickerOpen, setStatePickerOpen] = useState(false);
  const [cityPickerOpen, setCityPickerOpen] = useState(false);
  const [selectedDeliveryKey, setSelectedDeliveryKey] = useState(/** @type {string | null} */(null));
  const [deliveryModalVisible, setDeliveryModalVisible] = useState(false);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [shopDeliveries, setShopDeliveries] = useState(
    /** @type {Map<number, NonNullable<ReturnType<typeof normalizeShopDelivery>>>} */(new Map()),
  );
  const [isLocating, setIsLocating] = useState(false);
  const { locate, locationOverlay } = useLocationLookup();

  const [touchedSubmit, setTouchedSubmit] = useState(false);
  const [formBanner, setFormBanner] = useState('');
  const [orderSummaryOpen, setOrderSummaryOpen] = useState(false);
  const [walletBalance, setWalletBalance] = useState(/** @type {number | null} */(null));
  const [deliveryBlockedOpen, setDeliveryBlockedOpen] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [sendingQuote, setSendingQuote] = useState(false);
  const [bottomToast, setBottomToast] = useState('');
  const toastTimerRef = useRef((null));

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const rawNav = route.params?.checkoutLines;
      const hasNavLines = Array.isArray(rawNav) && rawNav.length > 0;

      if (hasNavLines) {
        setCartLoading(true);
        void (async () => {
          const normalized = rawNav
            .map((row, i) => normalizeCheckoutLine(row, i))
            .filter((x) => x != null);
          const hydrated = await Promise.all(
            normalized.map(async (line) => {
              if (!line.productId) return line;
              if (line.image && line.title && line.title !== 'Chat invoice') return line;
              try {
                const data = await getStorefrontProduct(line.productId);
                const detail = normalizeStorefrontProductDetail(data);
                if (!detail) return line;
                const title = line.title && line.title !== 'Chat invoice'
                  ? line.title
                  : String(detail.name ?? line.title).trim() || line.title;
                return {
                  ...line,
                  title,
                  image: line.image || getProductImageUri(detail) || '',
                };
              } catch {
                return line;
              }
            }),
          );
          if (!cancelled) {
            setCheckoutLines(/** @type {typeof checkoutLines} */(hydrated));
            setCartLoading(false);
          }
        })();
        return () => {
          cancelled = true;
        };
      }

      (async () => {
        setCartLoading(true);
        try {
          const { lines: raw } = await fetchBuyerCart();
          if (cancelled) return;
          const lines = Array.isArray(raw) ? raw : [];
          const mapped = lines
            .map((l, i) => {
              const row = l && typeof l === 'object' ? /** @type {Record<string, unknown>} */ (l) : {};
              return normalizeCheckoutLine(
                {
                  key: String(row.id ?? ''),
                  cartItemId: row.cartItemId,
                  title: row.title,
                  image: row.image,
                  unitPrice: row.unitPrice,
                  qty: row.qty,
                  sku: row.sku,
                  inventoryId: row.inventoryId ?? row.inventory_id,
                  productId: row.productId ?? row.product_id,
                  shop_id: row.shop_id ?? row.shopId,
                },
                i,
              );
            })
            .filter((x) => x != null);

          const withShops = await Promise.all(
            mapped.map(async (line) => {
              if (line.shop_id || !line.productId) return line;
              try {
                const res = await fetchBuyerCartProductShopId(line.productId);
                const sid = parseShopId(
                  res && typeof res === 'object'
                    ? /** @type {Record<string, unknown>} */ (res).shop_id
                    : null,
                );
                return sid ? { ...line, shop_id: sid } : line;
              } catch {
                return line;
              }
            }),
          );
          if (!cancelled) setCheckoutLines(/** @type {typeof checkoutLines} */(withShops));
        } catch {
          if (!cancelled) setCheckoutLines([]);
        } finally {
          if (!cancelled) setCartLoading(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [route.params]),
  );

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      setFullName((prev) => (prev.trim() ? prev : user.displayName || ''));
      setEmail((prev) => (prev.trim() ? prev : user.email || ''));
      setPhone((prev) => (prev.trim() ? prev : user.phone || ''));
      const nextState = matchNgState(user.locationObj?.state || '');
      const nextCity = nextState ? matchCity(nextState, user.locationObj?.city || '') : '';
      if (nextState) setCountry((prev) => (prev.trim() ? prev : nextState));
      if (nextCity) setCity((prev) => (prev.trim() ? prev : nextCity));
    }, [user]),
  );

  useEffect(() => {
    if (!isChatInvoice || !invoiceShippingAddress) return;
    const addr = invoiceShippingAddress;
    const nextStreet = String(addr.street ?? addr.street_address ?? '').trim();
    const nextArea1 = String(addr.area1 ?? addr.area_1 ?? addr.junction ?? '').trim();
    const nextArea2 = String(addr.area2 ?? addr.area_2 ?? '').trim();
    const nextZip = String(addr.zip ?? addr.zipcode ?? addr.zip_code ?? '').trim();
    const nextState = matchNgState(addr.state) || matchNgState(addr.label);
    const nextCity = nextState
      ? matchCity(nextState, addr.city) || matchCityLoose(nextState, [addr.city, addr.label])
      : '';
    if (nextStreet) setStreet(nextStreet);
    if (nextArea1) setArea1(nextArea1);
    if (nextArea2) setArea2(nextArea2);
    if (nextZip) setZip(nextZip);
    if (nextState) setCountry(nextState);
    if (nextCity) setCity(nextCity);
  }, [isChatInvoice, invoiceShippingAddress]);

  const subtotal = useMemo(
    () => checkoutLines.reduce((s, l) => s + l.unitPrice * l.qty, 0),
    [checkoutLines],
  );
  const totalUnits = useMemo(
    () => checkoutLines.reduce((s, l) => s + Math.max(1, Number(l.qty) || 1), 0),
    [checkoutLines],
  );

  const deliveryLocations = useMemo(() => {
    /** @type {Map<number, number>} */
    const qtyByShop = new Map();
    for (const line of checkoutLines) {
      const sid = parseShopId(line.shop_id);
      if (!sid) continue;
      qtyByShop.set(sid, (qtyByShop.get(sid) || 0) + Math.max(1, line.qty || 1));
    }
    const shops = [];
    for (const [shopId, itemCount] of qtyByShop.entries()) {
      const delivery = shopDeliveries.get(shopId) || null;
      if (!delivery) continue;
      shops.push({ shopId, itemCount, delivery });
    }
    return mergeCheckoutDeliveryLocations(shops);
  }, [checkoutLines, shopDeliveries]);

  const selectedDelivery = useMemo(
    () => deliveryLocations.find((loc) => loc.key === selectedDeliveryKey) || null,
    [deliveryLocations, selectedDeliveryKey],
  );

  const shippingCost = selectedDelivery
    ? Number(selectedDelivery.checkoutFee) || 0
    : 0;
  const shippingLabel = selectedDelivery
    ? formatNaira(shippingCost)
    : deliveryLocations.length
      ? 'Select location'
      : '—';
  const estimatedShippingFee = useMemo(() => {
    if (!selectedDelivery?.perShop?.length || !checkoutLines.length) return null;
    try {
      return selectedDelivery.perShop.reduce((sum, shop) => {
        const shopLines = checkoutLines.filter(
          (line) => parseShopId(line.shop_id) === shop.shopId,
        );
        const items = (shopLines.length ? shopLines : [{ qty: shop.itemCount }]).map((line) => ({
          quantity: Math.max(1, Math.round(Number(line.qty) || 1)),
        }));
        const estimate = calculateEstimatedShippingFee({
          baseShippingFee: Number(shop.fee) || 0,
          additionalItemDiscountPercent: Number(shop.discountPercent) || 0,
          safetyBufferPercent: 30,
          items,
        });
        return sum + estimate.estimatedShippingFee;
      }, 0);
    } catch {
      return null;
    }
  }, [checkoutLines, selectedDelivery]);
  const [escrowCharge, setEscrowCharge] = useState(null);
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [promoName, setPromoName] = useState('');
  const [promoMinOrder, setPromoMinOrder] = useState(0);
  const [promoDisclaimer, setPromoDisclaimer] = useState('');
  const [shippingSubsidy, setShippingSubsidy] = useState(0);
  const listedShipping =
    isChatInvoice && Number.isFinite(invoiceShippingFee) && invoiceShippingFee >= 0
      ? invoiceShippingFee
      : estimatedShippingFee != null
        ? estimatedShippingFee
        : shippingCost;
  const chargedShipping = Math.max(0, listedShipping - shippingSubsidy);
  const total = Math.max(0, subtotal - promoDiscount + chargedShipping + (escrowCharge || 0));

  useEffect(() => {
    if (!(subtotal > 0)) {
      setEscrowCharge(0);
      setPromoDiscount(0);
      setPromoName('');
      setPromoMinOrder(0);
      setShippingSubsidy(0);
      return;
    }
    let cancelled = false;
    setEscrowCharge(null);
    fetchEscrowFee(subtotal)
      .then((fee) => {
        if (!cancelled) setEscrowCharge(fee);
      })
      .catch(() => {
        if (!cancelled) setEscrowCharge(null);
      });
    return () => {
      cancelled = true;
    };
  }, [subtotal]);

  useEffect(() => {
    if (!(subtotal > 0)) {
      setPromoDiscount(0);
      setPromoName('');
      setPromoMinOrder(0);
      setPromoDisclaimer('');
      setShippingSubsidy(0);
      return undefined;
    }
    let cancelled = false;
    fetchPromotion(subtotal, listedShipping)
      .then((promo) => {
        if (cancelled) return;
        setPromoDiscount(Number(promo.discount) || 0);
        setPromoName(String(promo.name || '').trim());
        setPromoMinOrder(Math.max(0, Number(promo.minimumOrderAmount) || 0));
        setShippingSubsidy(Math.max(0, Number(promo.shippingSubsidy) || 0));
        if (promo.enabled || promo.freeShippingEnabled) {
          const mins = [
            promo.enabled ? promo.minimumOrderAmount : 0,
            promo.freeShippingEnabled ? promo.freeShippingMinimumOrderAmount : 0,
          ].filter((n) => n > 0);
          const threshold = mins.length ? Math.min(...mins) : 0;
          setPromoDisclaimer(
            threshold > 0
              ? `Promo applies to orders from ${formatNaira(threshold)}. Escrow fees still apply.`
              : 'Limited-time DeeDyte platform offer. Escrow fees still apply.',
          );
        } else {
          setPromoDisclaimer('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPromoDiscount(0);
          setPromoName('');
          setPromoMinOrder(0);
          setPromoDisclaimer('');
          setShippingSubsidy(0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [subtotal, listedShipping]);

  useEffect(() => {
    const shopIds = [
      ...new Set(
        checkoutLines
          .map((l) => parseShopId(l.shop_id))
          .filter((id) => id != null),
      ),
    ];
    if (!shopIds.length) {
      setShopDeliveries(new Map());
      setDeliveryLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setDeliveryLoading(true);
      /** @type {Map<number, NonNullable<ReturnType<typeof normalizeShopDelivery>>>} */
      const next = new Map();
      await Promise.all(
        shopIds.map(async (shopId) => {
          try {
            const raw = await getStorefrontShopDelivery(shopId);
            const normalized = normalizeShopDelivery(raw);
            if (normalized) next.set(shopId, normalized);
          } catch {
            /* shop without zones */
          }
        }),
      );
      if (!cancelled) {
        setShopDeliveries(next);
        setDeliveryLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [checkoutLines]);

  useEffect(() => {
    if (!selectedDeliveryKey) return;
    if (!deliveryLocations.some((loc) => loc.key === selectedDeliveryKey)) {
      setSelectedDeliveryKey(null);
    }
  }, [deliveryLocations, selectedDeliveryKey]);

  useEffect(() => {
    const stateName = String(country || '').trim().toLowerCase();
    if (!stateName) return;
    const match = deliveryLocations.find((loc) => String(loc.name || '').trim().toLowerCase() === stateName);
    if (match && match.key !== selectedDeliveryKey) {
      setSelectedDeliveryKey(match.key);
    }
  }, [country, deliveryLocations, selectedDeliveryKey]);

  const errors = useMemo(() => {
    const e = /** @type {Record<string, string>} */ ({});
    if (!fullName.trim()) e.fullName = 'Full name is required.';
    if (!email.trim()) e.email = 'Email is required.';
    else if (!isValidEmail(email)) e.email = 'Enter a valid email address.';
    if (!phone.trim()) e.phone = 'Phone number is required.';
    else if (!isValidPhone(phone)) e.phone = 'Enter a valid phone number.';
    if (!street.trim()) e.street = 'Street address is required.';
    else if (!isValidStreet(street)) e.street = 'Enter a complete street address.';
    if (!area1.trim()) e.area1 = 'Area 1 is required.';
    if (!matchCity(country, city)) e.city = 'Select a city.';
    if (!matchNgState(country)) e.country = 'Select a state.';
    return e;
  }, [fullName, email, phone, street, area1, city, country]);

  const showErrors = touchedSubmit;
  const hasBlockingErrors = Object.keys(errors).length > 0;
  const hasEmptyRequiredFields = useMemo(
    () => !fullName.trim() || !email.trim() || !phone.trim() || !street.trim() || !area1.trim(),
    [fullName, email, phone, street, area1],
  );

  const showBottomToast = useCallback((message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setBottomToast(message);
    toastTimerRef.current = setTimeout(() => {
      setBottomToast('');
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const onUseCurrentLocation = useCallback(async () => {
    if (isLocating) return;
    setIsLocating(true);
    setFormBanner('');
    try {
      const coords = await locate();
      if (!coords) return;
      const { latitude, longitude } = coords;
      const place = await reverseGeocodeToPlace(latitude, longitude);
      const nextStreet = String(place?.street ?? '').trim();
      const nextZip = String(place?.zip ?? '').trim();
      const nextState = matchNgState(String(place?.state ?? ''));
      const nextCity = nextState
        ? matchCityLoose(nextState, [place?.suburb, place?.town, place?.city, place?.neighbourhood])
        : '';
      const areaCandidates = [place?.suburb, place?.town, place?.neighbourhood, place?.city]
        .map((item) => String(item ?? '').trim())
        .filter(Boolean);
      const nextArea1 = areaCandidates.find((item) => item.toLowerCase() !== nextCity.toLowerCase()) || areaCandidates[0] || '';
      const nextArea2 = areaCandidates.find(
        (item) => item.toLowerCase() !== nextArea1.toLowerCase() && item.toLowerCase() !== nextCity.toLowerCase(),
      ) || '';

      if (nextStreet) setStreet(nextStreet);
      if (nextArea1) setArea1(nextArea1);
      if (nextArea2) setArea2(nextArea2);
      if (nextZip) setZip(nextZip);
      if (nextState) setCountry(nextState);
      if (nextCity) setCity(nextCity);

      if (!nextStreet && !nextArea1 && !nextCity && !nextZip && !nextState) {
        setFormBanner('We found your location, but could not extract an address. Please fill it in manually.');
        return;
      }

      showBottomToast('Address autofilled from your current location.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not access your location.';
      setFormBanner(msg || 'Could not access your location.');
    } finally {
      setIsLocating(false);
    }
  }, [isLocating, locate, showBottomToast]);

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const buildCheckoutPayload = useCallback((reference) => {
    const shippingSummary = [street.trim(), area1.trim(), area2.trim(), city.trim(), zip.trim(), country.trim()]
      .filter(Boolean)
      .join(', ');
    const uid = Number(user?.id);
    const shippingMethod = isChatInvoice
      ? ''
      : selectedDelivery
        ? `vendor_delivery:${selectedDelivery.name}`
        : 'vendor_delivery';
    const feeByShop = new Map();
    if (!isChatInvoice && selectedDelivery?.perShop?.length) {
      for (const shopFee of selectedDelivery.perShop) {
        const shopLines = checkoutLines.filter(
          (line) => parseShopId(line.shop_id) === shopFee.shopId,
        );
        const items = (shopLines.length ? shopLines : [{ qty: shopFee.itemCount }]).map((line) => ({
          quantity: Math.max(1, Math.round(Number(line.qty) || 1)),
        }));
        const estimate = calculateEstimatedShippingFee({
          baseShippingFee: Number(shopFee.fee) || 0,
          additionalItemDiscountPercent: Number(shopFee.discountPercent) || 0,
          safetyBufferPercent: 30,
          items,
        });
        feeByShop.set(shopFee.shopId, estimate.estimatedShippingFee);
      }
    }
    const shopCount = Object.keys(
      checkoutLines.reduce((acc, line) => {
        const sid = String(parseShopId(line.shop_id) || line.shop_id || 'default-shop');
        acc[sid] = true;
        return acc;
      }, {}),
    ).length;
    const ordersByShop = checkoutLines.reduce((acc, line) => {
      const shopId = String(parseShopId(line.shop_id) || line.shop_id || 'default-shop');
      if (!acc[shopId]) acc[shopId] = [];
      acc[shopId].push({
        item_id: String(line.productId || (isChatInvoice ? 'chat-invoice' : '')),
        unit: line.qty,
        unit_price: line.unitPrice,
        total: line.unitPrice * line.qty,
        cart_id: line.cartItemId,
      });
      return acc;
    }, {});
    const orders = Object.entries(ordersByShop).map(([shopId, items]) => {
      const orderSubtotal = items.reduce((sum, item) => sum + item.total, 0);
      const numericShopId = Number(shopId);
      let shopShipping = 0;
      if (Number.isFinite(numericShopId) && feeByShop.has(numericShopId)) {
        shopShipping = feeByShop.get(numericShopId) || 0;
      } else if (shopCount === 1) {
        // Send the listed shipping fee. Server applies platform free-shipping subsidy.
        shopShipping = isChatInvoice ? listedShipping : chargedShipping;
      }
      return {
        shop_id: shopId,
        shipping_fee: shopShipping,
        shipping_fee_fixed: isChatInvoice,
        chat_room_id: isChatInvoice && chatRoomIdParam ? chatRoomIdParam : undefined,
        shipping_method: shippingMethod,
        subtotal: orderSubtotal,
        items,
      };
    });
    const routeFulfillment = String(route.params?.invoiceFulfillment ?? '')
      .trim()
      .toLowerCase();
    const addressFulfillment = String(invoiceShippingAddress?.fulfillment ?? '')
      .trim()
      .toLowerCase();
    const invoiceShipFee = Number(route.params?.invoiceShipping);
    const isPickupOrder = isChatInvoice && (
      routeFulfillment === 'pickup'
      || addressFulfillment === 'pickup'
      || (Number.isFinite(invoiceShipFee) && invoiceShipFee === 0 && routeFulfillment !== 'delivery')
    );
    return {
      customer_id: String(uid),
      shipping_address: {
        state: String(country || '').trim(),
        city: city.trim(),
        street_address: street.trim(),
        area_1: area1.trim(),
        area_2: area2.trim(),
        zipcode: zip.trim(),
        ...(isChatInvoice
          ? {
              fulfillment: isPickupOrder ? 'pickup' : 'delivery',
              ...(String(invoiceShippingAddress?.label ?? '').trim()
                ? { label: String(invoiceShippingAddress.label).trim() }
                : isPickupOrder
                  ? { label: 'Pickup at vendor' }
                  : {}),
            }
          : {}),
      },
      shipping_city: city.trim(),
      shipping_summary: shippingSummary,
      delivery_location: selectedDelivery?.name || '',
      delivery_location_key: selectedDelivery?.key || '',
      tax: 0,
      orders,
      reference,
    };
  }, [
    street, area1, area2, city, zip, country, user?.id, selectedDelivery, checkoutLines, chargedShipping,
    listedShipping, isChatInvoice, chatRoomIdParam, invoiceShippingAddress, route.params?.invoiceFulfillment,
    route.params?.invoiceShipping,
  ]);

  const onContinue = useCallback(() => {
    setTouchedSubmit(true);
    setFormBanner('');
    if (subtotal <= 0) {
      setFormBanner('Your cart is empty. Add items before paying.');
      return;
    }
    if (escrowCharge == null) {
      Alert.alert('Escrow fee', 'The escrow fee is still loading. Wait a moment and try again.');
      return;
    }
    if (hasEmptyRequiredFields) {
      showBottomToast('Please fill in all required fields.');
      return;
    }
    if (hasBlockingErrors) {
      setFormBanner('Please complete all fields correctly before continuing.');
      return;
    }
    if (!isChatInvoice && deliveryLoading) {
      Alert.alert('Checking delivery', 'Please wait while we confirm where this shop delivers.');
      return;
    }
    if (!isChatInvoice) {
      const selectedState = String(country || '').trim();
      const shipsToState = deliveryLocations.some(
        (loc) => String(loc.name || '').trim().toLowerCase() === selectedState.toLowerCase(),
      );
      if (!shipsToState) {
        setDeliveryBlockedOpen(true);
        return;
      }
    }
    setOrderSummaryOpen(true);
  }, [
    subtotal,
    escrowCharge,
    hasEmptyRequiredFields,
    hasBlockingErrors,
    showBottomToast,
    deliveryLoading,
    country,
    deliveryLocations,
    isChatInvoice,
  ]);

  const onConfirmDeliveryLocation = useCallback(() => {
    if (!selectedDeliveryKey) return;
    const loc = deliveryLocations.find((l) => l.key === selectedDeliveryKey);
    const matchedCity = matchCity(country, loc?.name || '');
    if (matchedCity && !city.trim()) {
      setCity(matchedCity);
    }
    setDeliveryModalVisible(false);
  }, [selectedDeliveryKey, deliveryLocations, city, country]);

  useEffect(() => {
    if (!orderSummaryOpen) return undefined;
    let cancelled = false;
    fetchWallet()
      .then((row) => {
        if (cancelled) return;
        const kobo = Number(row?.balance_kobo);
        setWalletBalance(Number.isFinite(kobo) ? kobo / 100 : 0);
      })
      .catch(() => {
        if (!cancelled) setWalletBalance(0);
      });
    return () => {
      cancelled = true;
    };
  }, [orderSummaryOpen]);

  const walletCoversTotal = walletBalance != null && walletBalance >= total;

  const continueToPayment = useCallback(() => {
    setOrderSummaryOpen(false);
    if (!walletCoversTotal) {
      const shortfall = Math.max(0, total - (walletBalance || 0));
      const uid = Number(user?.id);
      navigation.navigate('Checkout-wallet-topup', {
        orderTotal: total,
        walletBalance: walletBalance || 0,
        transferAmount: shortfall > 0 && shortfall < 100 ? 100 : shortfall,
        subtotal,
        shipping: chargedShipping,
        listedShipping,
        shippingSubsidy,
        discount: promoDiscount,
        promoName,
        itemCount: totalUnits,
        checkout: buildCheckoutPayload(`wallet_${uid}_${Date.now()}`),
        chatInvoicePaid: chatInvoicePaid
          ? { ...chatInvoicePaid, lines: checkoutLines, total }
          : undefined,
      });
      return;
    }
    Alert.alert(
      'Confirm Checkout',
      'Are you sure you want to proceed with checkout? Please review your order details and confirm to continue with payment.',
      [
        {
          text: 'Cancel',
          style: 'destructive',
        },
        {
          text: 'Checkout',
          onPress: () => {
            const uid = Number(user?.id);
            const checkout = buildCheckoutPayload(`wallet_${uid}_${Date.now()}`);
            setIsPaying(true);
            completeCheckoutOrder(checkout)
              .then((data) => {
                setIsPaying(false);
                if (chatInvoicePaid) {
                  void postChatInvoicePaid({ ...chatInvoicePaid, reference: checkout.reference, lines: checkoutLines, total });
                }
                navigation.replace('Payment-success', {
                  reference: checkout.reference,
                  subtotal,
                  shipping: chargedShipping,
                  listedShipping,
                  shippingSubsidy,
                  discount: promoDiscount,
                  promoName,
                  total,
                  itemCount: totalUnits,
                  rooms: Array.isArray(data?.rooms) ? data.rooms : [],
                });
              })
              .catch((err) => {
                setIsPaying(false);
                const message = err instanceof Error ? err.message : 'Could not complete checkout.';
                Alert.alert('Checkout', message);
              });
          },
        },
      ],
    );

  }, [
    navigation,
    total,
    walletBalance,
    walletCoversTotal,
    user?.id,
    subtotal,
    chargedShipping,
    listedShipping,
    shippingSubsidy,
    promoDiscount,
    promoName,
    totalUnits,
    buildCheckoutPayload,
    chatInvoicePaid,
    checkoutLines,
  ]);

  const inputStyle = (key) => [
    styles.input,
    showErrors && errors[key] ? styles.inputError : null,
  ];

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      <View style={[styles.root, { paddingTop: 5 }]}>
        <Modal visible={sendingQuote} transparent animationType="fade" onRequestClose={() => { }}>
          <View style={styles.quoteOverlay}>
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text style={styles.quoteOverlayText}>Sending your shipping fee request…</Text>
          </View>
        </Modal>
        <StatusBar barStyle="dark-content" backgroundColor={CARD_BG} />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollInner, { paddingBottom: Platform.OS === 'ios' ? 180 : 210 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {cartLoading ? (
            <Text style={styles.loadingText}>Loading your order…</Text>
          ) : subtotal <= 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>Nothing to check out</Text>
              <Text style={styles.emptyBody}>Your cart is empty. Go back and add products first.</Text>
              <Pressable style={styles.primaryBtn} onPress={() => navigation.navigate('cart')}>
                <Text style={styles.primaryBtnText}>Return to cart</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {/* <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  {checkoutLines.length > 1 ? `Your order (${checkoutLines.length} items)` : 'Your order'}
                </Text>
                <OrderLinesList
                  lines={checkoutLines}
                  styles={styles}
                  onChangeQty={isChatInvoice ? onChangeLineQty : undefined}
                />
              </View> */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Contact information</Text>
                {formBanner ? (
                  <View style={styles.formBanner}>
                    <Text style={styles.formBannerText}>{formBanner}</Text>
                  </View>
                ) : null}

                <Text style={styles.label}>Full name</Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Full name"
                  placeholderTextColor="#AAA"
                  style={inputStyle('fullName')}
                  autoCapitalize="words"
                  accessibilityLabel="Full name"
                />
                {showErrors && errors.fullName ? <Text style={styles.errorText}>{errors.fullName}</Text> : null}

                <Text style={styles.label}>Email</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="Email"
                  placeholderTextColor="#AAA"
                  style={inputStyle('email')}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Email"
                />
                {showErrors && errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}

                <Text style={styles.label}>Phone</Text>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="Phone"
                  placeholderTextColor="#AAA"
                  style={inputStyle('phone')}
                  keyboardType="phone-pad"
                  accessibilityLabel="Phone"
                />
                {showErrors && errors.phone ? <Text style={styles.errorText}>{errors.phone}</Text> : null}
              </View>

              <View style={styles.card}>
                <View style={styles.cardTitleRow}>
                  <Text style={styles.cardTitle}>Shipping address</Text>
                  {locationOverlay}
                  {addressLocked ? null : (
                  <Pressable
                    onPress={onUseCurrentLocation}
                    disabled={isLocating}
                    style={[styles.locationBtn, isLocating ? styles.locationBtnDisabled : null]}
                    accessibilityRole="button"
                    accessibilityLabel="Use current location"
                  >
                    <Icon name="locate-outline" size={14} color={PRIMARY} />
                    <Text style={styles.locationBtnText}>{isLocating ? 'Locating…' : 'Use current location'}</Text>
                  </Pressable>
                  )}
                </View>
                {addressLocked ? (
                  <Text style={styles.lockedHint}>
                    This address came with the invoice and can&apos;t be changed at checkout.
                  </Text>
                ) : null}

                <Text style={styles.label}>Street address</Text>
                <TextInput
                  value={street}
                  onChangeText={setStreet}
                  placeholder="123 Main Street"
                  placeholderTextColor="#AAA"
                  style={[inputStyle('street'), addressLocked && styles.inputLocked]}
                  editable={!addressLocked}
                  accessibilityLabel="Street address"
                />
                {showErrors && errors.street ? <Text style={styles.errorText}>{errors.street}</Text> : null}
                <Text style={styles.label}>Area 1 (e.g: Junction/Landmark)</Text>
                <TextInput
                  value={area1}
                  onChangeText={setArea1}
                  placeholder="Estate, landmark, or nearest bus stop"
                  placeholderTextColor="#AAA"
                  style={[inputStyle('area1'), addressLocked && styles.inputLocked]}
                  editable={!addressLocked}
                  accessibilityLabel="Area 1"
                />
                {showErrors && errors.area1 ? <Text style={styles.errorText}>{errors.area1}</Text> : null}

                <Text style={styles.label}>Area 2 (optional)</Text>
                <TextInput
                  value={area2}
                  onChangeText={setArea2}
                  placeholder="Extra landmark or direction"
                  placeholderTextColor="#AAA"
                  style={[inputStyle('area2'), addressLocked && styles.inputLocked]}
                  editable={!addressLocked}
                  accessibilityLabel="Area 2"
                />

                <Text style={styles.label}>State</Text>
                <Pressable
                  onPress={() => setStatePickerOpen(true)}
                  disabled={addressLocked}
                  style={[styles.countryBox, styles.statePicker, showErrors && errors.country ? styles.inputError : null, addressLocked && styles.inputLocked]}
                  accessibilityRole="button"
                  accessibilityLabel="Select state"
                >
                  <Text style={country ? styles.countryText : styles.statePlaceholder}>
                    {country || 'Select a state'}
                  </Text>
                  <Icon name="chevron-down" size={18} color={MUTED} />
                </Pressable>
                {showErrors && errors.country ? <Text style={styles.errorText}>{errors.country}</Text> : null}
                <Text style={styles.label}>City</Text>
                <Pressable
                  onPress={() => {
                    if (!country) {
                      setFormBanner('Select a state before choosing a city.');
                      return;
                    }
                    setCityPickerOpen(true);
                  }}
                  disabled={addressLocked}
                  style={[styles.countryBox, styles.statePicker, showErrors && errors.city ? styles.inputError : null, addressLocked && styles.inputLocked]}
                  accessibilityRole="button"
                  accessibilityLabel="Select city"
                >
                  <Text style={city ? styles.countryText : styles.statePlaceholder}>
                    {city || (country ? 'Select a city' : 'Select a state first')}
                  </Text>
                  <Icon name="chevron-down" size={18} color={MUTED} />
                </Pressable>
                {showErrors && errors.city ? <Text style={styles.errorText}>{errors.city}</Text> : null}

                <Text style={styles.label}>ZIP / Postal code (optional)</Text>
                <TextInput
                  value={zip}
                  onChangeText={setZip}
                  placeholder="101241"
                  placeholderTextColor="#AAA"
                  style={[inputStyle('zip'), addressLocked && styles.inputLocked]}
                  editable={!addressLocked}
                  keyboardType="default"
                  accessibilityLabel="ZIP or postal code"
                />
                {showErrors && errors.zip ? <Text style={styles.errorText}>{errors.zip}</Text> : null}


              </View>

              {/* <View style={styles.card}>
                <Text style={styles.sectionHeading}>Delivery location</Text>
                <Text style={styles.deliveryHint}>
                  Choose where this order should be delivered. The fee is based on the vendor&apos;s shipping zones.
                </Text>
                <Pressable
                  onPress={() => setDeliveryModalVisible(true)}
                  style={[
                    styles.deliveryCard,
                    selectedDelivery ? styles.deliveryCardSelected : styles.deliveryCardIdle,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Select delivery location"
                >
                  <View style={styles.deliveryIconWrap}>
                    <Icon name="car-outline" size={22} color={BRAND} />
                  </View>
                  <View style={styles.deliveryTextCol}>
                    <Text style={styles.deliveryTitle}>
                      {selectedDelivery
                        ? `Delivery to ${selectedDelivery.name}`
                        : deliveryLoading
                          ? 'Loading locations…'
                          : 'Select delivery location'}
                    </Text>
                    <Text style={styles.deliverySub}>
                      {selectedDelivery
                        ? 'Vendor delivery · fee added at checkout'
                        : deliveryLocations.length
                          ? `${deliveryLocations.length} state${deliveryLocations.length === 1 ? '' : 's'} available`
                          : 'No shared delivery locations for this cart'}
                    </Text>
                  </View>
                  <View style={styles.deliveryRight}>
                    <Text style={styles.deliveryPrice}>
                      {selectedDelivery ? formatNaira(shippingCost) : '—'}
                    </Text>
                    <Icon name="chevron-forward" size={18} color="#8A9194" />
                  </View>
                </Pressable>
                {showErrors && errors.delivery ? (
                  <Text style={styles.errorText}>{errors.delivery}</Text>
                ) : null}
              </View> */}

            </>
          )}
        </ScrollView>

        {subtotal > 0 && !cartLoading ? (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
            {/* <View style={styles.footerRow}>
              <Text style={styles.footerMuted}>Shipping</Text>
              <Text style={styles.footerMuted}>{shippingLabel}</Text>
            </View>
            <View style={styles.footerRow}>
              <Text style={styles.footerMuted}>Escrow charges</Text>
              <Text style={styles.footerMuted}>{formatNaira(escrowCharge)}</Text>
            </View>
            <View style={styles.footerRowTotal}>
              <Text style={styles.totalWord}>Total</Text>
              <Text style={styles.totalAmount}>{formatNaira(total)}</Text>
            </View> */}
            {/* <Pressable
              style={[styles.continueBtn, isPaying ? styles.payBtnDisabled : null]}
              onPress={onContinue}
              disabled={isPaying}
              accessibilityRole="button"
            >
              <Text style={styles.continueBtnText}>{isPaying ? 'Sending order…' : 'Request shipping fee'}</Text>
            </Pressable> */}
            <Pressable
              style={[styles.continueBtn, isPaying ? styles.payBtnDisabled : null]}
              onPress={onContinue}
              disabled={isPaying}
              accessibilityRole="button"
            >
              <Text style={styles.continueBtnText}>Continue</Text>
            </Pressable>
          </View>
        ) : null}

        <Modal
          visible={orderSummaryOpen}
          animationType="slide"
          transparent
          onRequestClose={() => setOrderSummaryOpen(false)}
        >
          <View style={styles.orderModalRoot}>
            <Pressable style={styles.orderModalBackdrop} onPress={() => setOrderSummaryOpen(false)} accessibilityLabel="Close" />
            <View style={[styles.orderModalSheet, { paddingBottom: Math.max(insets.bottom, 20) }]}>
              <View style={styles.orderModalGrabberWrap}>
                <View style={styles.orderModalGrabber} />
              </View>
              <Text style={styles.orderModalTitle}>Your order</Text>
              <Text style={styles.orderModalSubtitle}>Review what you are about to pay for</Text>
              <ScrollView
                style={styles.orderModalScroll}
                contentContainerStyle={styles.orderModalScrollContent}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.orderModalCard}>
                  <OrderLinesList
                    lines={checkoutLines}
                    styles={styles}
                    onChangeQty={isChatInvoice ? onChangeLineQty : undefined}
                  />
                </View>
                <View style={styles.orderModalTotals}>
                  <View style={styles.orderModalTotalRow}>
                    <Text style={styles.orderModalTotalLabel}>Subtotal</Text>
                    <Text style={styles.orderModalTotalValue}>{formatNaira(subtotal)}</Text>
                  </View>
                  <View style={styles.orderModalTotalRow}>
                    <Text style={styles.orderModalTotalLabel}>{isChatInvoice ? 'Shipping' : 'Estimated Shipping'}</Text>
                    {shippingSubsidy > 0 && listedShipping > 0 ? (
                      <View style={styles.orderModalSlashWrap}>
                        <Text style={styles.orderModalTotalValue}>
                          {chargedShipping <= 0 ? 'Free' : formatNaira(chargedShipping)}
                        </Text>
                        <Text style={styles.orderModalSlashPrice}>{formatNaira(listedShipping)}</Text>
                      </View>
                    ) : (
                      <Text style={styles.orderModalTotalValue}>
                        {isChatInvoice
                          ? formatNaira(chargedShipping)
                          : estimatedShippingFee == null ? shippingLabel : formatNaira(estimatedShippingFee)}
                      </Text>
                    )}
                  </View>
                  <View style={styles.orderModalTotalRow}>
                    <Text style={styles.orderModalTotalLabel}>Escrow charges</Text>
                    <Text style={styles.orderModalTotalValue}>{escrowCharge == null ? '…' : formatNaira(escrowCharge)}</Text>
                  </View>
                  {promoDiscount > 0 ? (
                    <View style={styles.orderModalTotalRow}>
                      <Text style={styles.orderModalTotalLabel}>
                        {promoName ? `Discount (${promoName})` : 'Discount'}
                      </Text>
                      <Text style={styles.orderModalTotalValue}>-{formatNaira(promoDiscount)}</Text>
                    </View>
                  ) : promoName && promoMinOrder > subtotal ? (
                    <View style={styles.orderModalTotalRow}>
                      <Text style={styles.orderModalPromoHint}>
                        {promoName}: add {formatNaira(promoMinOrder - subtotal)} more in items to unlock
                      </Text>
                    </View>
                  ) : null}
                  <View style={[styles.orderModalTotalRow, styles.orderModalTotalRowGrand]}>
                    <Text style={styles.orderModalGrandLabel}>Total</Text>
                    {promoDiscount > 0 || shippingSubsidy > 0 ? (
                      <View style={styles.orderModalSlashWrap}>
                        <Text style={styles.orderModalGrandValue}>{formatNaira(total)}</Text>
                        <Text style={styles.orderModalSlashPrice}>
                          {formatNaira(subtotal + listedShipping + (escrowCharge || 0))}
                        </Text>
                      </View>
                    ) : (
                      <Text style={styles.orderModalGrandValue}>{formatNaira(total)}</Text>
                    )}
                  </View>
                  <View style={styles.orderModalTotalRow}>
                    <Text style={styles.orderModalWalletLabel}>Wallet balance</Text>
                    <Text style={styles.orderModalWalletValue}>
                      {walletBalance == null ? '…' : formatNaira(walletBalance)}
                    </Text>
                  </View>
                  {promoDisclaimer ? (
                    <Text style={styles.orderModalPromoDisclaimer}>{promoDisclaimer}</Text>
                  ) : null}
                </View>
              </ScrollView>
              <Pressable
                style={[styles.orderModalContinueBtn, isPaying ? styles.payBtnDisabled : null]}
                onPress={continueToPayment}
                disabled={isPaying}
                accessibilityRole="button"
                accessibilityLabel="Continue to payment"
              >
                <Text style={styles.orderModalContinueBtnText}>
                  {isPaying
                    ? 'Confirm Delivery Fee'
                    : walletCoversTotal
                      ? `Pay Now ${formatNaira(total)}`
                      : 'Top Up Wallet And Pay'}
                </Text>
              </Pressable>
              <Pressable
                style={styles.orderModalCloseLink}
                onPress={() => setOrderSummaryOpen(false)}
                accessibilityRole="button"
              >
                <Text style={styles.orderModalCloseLinkText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
        <Modal
          visible={deliveryBlockedOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setDeliveryBlockedOpen(false)}
        >
          <View style={styles.blockRoot}>
            <View style={styles.blockCard}>
              <Text style={styles.blockTitle}>Delivery unavailable</Text>
              <Text style={styles.blockBody}>
                {String(country || '').trim()
                  ? `The vendor does not ship to ${String(country).trim()}.`
                  : 'The vendor does not ship to the selected location.'}
                {' '}This shop delivers to:
              </Text>
              <ScrollView style={styles.blockList} contentContainerStyle={styles.blockListContent}>
                {deliveryLocations.length ? (
                  deliveryLocations.map((loc) => (
                    <View key={loc.key || loc.name} style={styles.blockChip}>
                      <Text style={styles.blockChipText}>{loc.name}</Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.blockEmpty}>No delivery states have been set for this shop yet.</Text>
                )}
              </ScrollView>
              <Pressable
                style={styles.blockBtn}
                onPress={() => setDeliveryBlockedOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close delivery warning"
              >
                <Text style={styles.blockBtnText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
        <Modal
          visible={cityPickerOpen}
          animationType="slide"
          transparent
          onRequestClose={() => setCityPickerOpen(false)}
        >
          <View style={styles.orderModalRoot}>
            <Pressable style={styles.orderModalBackdrop} onPress={() => setCityPickerOpen(false)} accessibilityLabel="Close city list" />
            <View style={[styles.orderModalSheet, { paddingBottom: Math.max(insets.bottom, 16), maxHeight: '70%' }]}>
              <View style={styles.orderModalGrabberWrap}>
                <View style={styles.orderModalGrabber} />
              </View>
              <Text style={styles.orderModalTitle}>Select city</Text>
              <FlatList
                data={citiesForState(country)}
                keyExtractor={(item) => item}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => {
                  const selected = item === city;
                  return (
                    <Pressable
                      onPress={() => {
                        setCity(item);
                        setCityPickerOpen(false);
                      }}
                      style={styles.stateRow}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text style={[styles.stateRowText, selected ? styles.stateRowTextSelected : null]}>{item}</Text>
                      {selected ? <Icon name="checkmark" size={18} color={PRIMARY} /> : null}
                    </Pressable>
                  );
                }}
              />
            </View>
          </View>
        </Modal>
        <Modal
          visible={statePickerOpen}
          animationType="slide"
          transparent
          onRequestClose={() => setStatePickerOpen(false)}
        >
          <View style={styles.orderModalRoot}>
            <Pressable style={styles.orderModalBackdrop} onPress={() => setStatePickerOpen(false)} accessibilityLabel="Close state list" />
            <View style={[styles.orderModalSheet, { paddingBottom: Math.max(insets.bottom, 16), maxHeight: '70%' }]}>
              <View style={styles.orderModalGrabberWrap}>
                <View style={styles.orderModalGrabber} />
              </View>
              <Text style={styles.orderModalTitle}>Select state</Text>
              <FlatList
                data={zones.map((zone) => zone.name)}
                keyExtractor={(item) => item}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => {
                  const selected = item === country;
                  return (
                    <Pressable
                      onPress={() => {
                        setCountry(item);
                        setCity((prev) => matchCity(item, prev));
                        setStatePickerOpen(false);
                      }}
                      style={styles.stateRow}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text style={[styles.stateRowText, selected ? styles.stateRowTextSelected : null]}>{item}</Text>
                      {selected ? <Icon name="checkmark" size={18} color={PRIMARY} /> : null}
                    </Pressable>
                  );
                }}
              />
            </View>
          </View>
        </Modal>
        <SelectDeliveryLocationModal
          visible={deliveryModalVisible}
          onClose={() => setDeliveryModalVisible(false)}
          locations={deliveryLocations}
          selectedKey={selectedDeliveryKey}
          onSelect={setSelectedDeliveryKey}
          onContinue={onConfirmDeliveryLocation}
          loading={deliveryLoading}
          continueLabel="Confirm location"
          emptyMessage="These vendors have not set overlapping delivery locations yet."
        />
        {bottomToast ? (
          <View pointerEvents="none" style={[styles.toastWrap, { bottom: Math.max(insets.bottom, 14) + 84 }]}>
            <View style={styles.toastBox}>
              <Text style={styles.toastText}>{bottomToast}</Text>
            </View>
          </View>
        ) : null}
        <WalletProcessingOverlay visible={isPaying} label="Processing payment…" />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  inputLocked: { opacity: 0.6 },
  lockedHint: {
    marginBottom: 12,
    fontSize: 12,
    lineHeight: 16,
    color: '#6B7280',
  },
  flex: { flex: 1 },
  quoteOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  quoteOverlayText: {
    marginTop: 16,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  root: {
    flex: 1,
    backgroundColor: PAGE_BG,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingVertical: 10,
    backgroundColor: CARD_BG,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BORDER,
  },
  headerIconBtn: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logo: {
    fontSize: 22,
    fontWeight: '800',
    color: PRIMARY,
    letterSpacing: -0.5,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  scroll: { flex: 1 },
  scrollInner: {
    paddingHorizontal: 8,
    paddingTop: 8,
  },
  loadingText: {
    textAlign: 'center',
    color: MUTED,
    marginTop: 24,
    fontSize: 15,
  },
  emptyCard: {
    backgroundColor: CARD_BG,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 20,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: '#111', marginBottom: 8 },
  emptyBody: { fontSize: 14, color: MUTED, textAlign: 'center', marginBottom: 16 },
  primaryBtn: {
    backgroundColor: PRIMARY,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 7,
  },
  primaryBtnText: { color: '#FFF', fontWeight: '700', fontSize: 15 },
  card: {
    backgroundColor: CARD_BG,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 16,
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111',
    marginBottom: 12,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  locationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 146, 110, 0.35)',
    backgroundColor: 'rgba(0, 146, 110, 0.08)',
    borderRadius: 7,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  locationBtnDisabled: {
    opacity: 0.7,
  },
  locationBtnText: {
    marginLeft: 6,
    color: PRIMARY,
    fontSize: 12,
    fontWeight: '700',
  },
  orderLine: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BORDER,
  },
  orderLineLast: {
    borderBottomWidth: 0,
  },
  orderThumb: {
    width: 56,
    height: 56,
    borderRadius: 7,
    backgroundColor: '#F5F5F5',
  },
  orderThumbPh: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BORDER,
  },
  orderLineBody: { flex: 1, marginLeft: 12, marginRight: 8, minWidth: 0 },
  orderTitle: { fontSize: 15, fontWeight: '600', color: '#111' },
  orderVariant: { fontSize: 13, color: MUTED, marginTop: 2 },
  orderMeta: { fontSize: 13, color: MUTED, marginTop: 4 },
  bulkAppliedNote: { marginTop: 2, fontSize: 12, fontWeight: '600', color: '#00926E' },
  qtyStepper: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 10 },
  qtyBtn: {
    width: 28,
    height: 28,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  qtyBtnDisabled: { opacity: 0.4 },
  qtyValue: { minWidth: 20, textAlign: 'center', fontSize: 15, fontWeight: '700', color: '#111' },
  orderLineTotal: { fontSize: 15, fontWeight: '700', color: '#111' },
  formBanner: {
    backgroundColor: ERROR_BG,
    borderRadius: 7,
    padding: 10,
    marginBottom: 12,
  },
  formBannerText: {
    color: ERROR,
    fontSize: 14,
    lineHeight: 20,
  },
  label: {
    fontSize: 12,
    color: MUTED,
    marginBottom: 6,
    marginTop: 4,
  },
  input: {
    backgroundColor: '#F5F5F5',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    fontSize: 16,
    color: '#111',
  },
  inputError: {
    borderColor: ERROR,
    backgroundColor: '#FFF8F8',
  },
  errorText: {
    color: ERROR,
    fontSize: 13,
    marginTop: 4,
    marginBottom: 4,
  },
  countryBox: {
    backgroundColor: '#F5F5F5',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  countryText: { fontSize: 16, color: '#111' },
  statePicker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statePlaceholder: { fontSize: 16, color: '#AAA' },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BORDER,
  },
  stateRowText: { fontSize: 16, color: '#111' },
  stateRowTextSelected: { color: PRIMARY, fontWeight: '700' },
  sectionHeading: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111',
    marginBottom: 10,
    marginTop: 4,
  },
  deliveryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 7,
    borderWidth: 1,
    padding: 14,
    marginBottom: 6,
    gap: 10,
  },
  deliveryCardSelected: {
    borderColor: BRAND,
    backgroundColor: PALE_GREEN,
  },
  deliveryCardIdle: {
    borderColor: BORDER,
    backgroundColor: CARD_BG,
  },
  deliveryIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PALE_GREEN,
  },
  deliveryTextCol: { flex: 1, paddingRight: 8 },
  deliveryTitle: { fontSize: 15, fontWeight: '700', color: '#111' },
  deliverySub: { fontSize: 12, color: MUTED, marginTop: 3, lineHeight: 17 },
  deliveryRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  deliveryPrice: { fontSize: 15, fontWeight: '800', color: BRAND },
  deliveryHint: {
    fontSize: 13,
    color: MUTED,
    lineHeight: 18,
    marginBottom: 12,
    marginTop: -4,
  },
  payRow: {
    backgroundColor: CARD_BG,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    paddingVertical: 16,
    paddingHorizontal: 14,
    marginBottom: 24,
  },
  payLabel: { fontSize: 16, fontWeight: '600', color: '#111', textAlign: 'center' },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: CARD_BG,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BORDER,
    paddingHorizontal: 16,
    paddingTop: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 12,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  footerRowTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  footerMuted: { fontSize: 15, color: '#444' },
  totalWord: { fontSize: 17, fontWeight: '800', color: '#111' },
  totalAmount: { fontSize: 18, fontWeight: '800', color: '#111' },
  continueBtn: {
    backgroundColor: PRIMARY,
    borderRadius: 7,
    paddingVertical: 16,
    alignItems: 'center',
  },
  continueBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  headerOrderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 7,
  },
  headerOrderBtnPressed: {
    opacity: 0.75,
  },
  headerOrderBtnDisabled: {
    opacity: 0.45,
  },
  headerOrderBtnLabel: {
    marginLeft: 4,
    fontSize: 15,
    fontWeight: '700',
    color: PRIMARY,
  },
  headerOrderBtnLabelDisabled: {
    color: '#BDBDBD',
  },
  blockRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  blockCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    paddingHorizontal: 18,
    paddingVertical: 20,
    maxHeight: '70%',
  },
  blockTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
    textAlign: 'center',
  },
  blockBody: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 20,
    color: '#6B7280',
    textAlign: 'center',
  },
  blockList: { marginTop: 14, flexGrow: 0 },
  blockListContent: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  blockChip: {
    borderRadius: 7,
    backgroundColor: '#E7F6EF',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  blockChipText: { fontSize: 13, fontWeight: '700', color: '#00926E' },
  blockEmpty: { fontSize: 14, color: '#6B7280', textAlign: 'center' },
  blockBtn: {
    marginTop: 16,
    backgroundColor: '#00926E',
    borderRadius: 7,
    paddingVertical: 12,
    alignItems: 'center',
  },
  blockBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  orderModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  orderModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  orderModalSheet: {
    backgroundColor: CARD_BG,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    paddingHorizontal: 16,
    paddingTop: 8,
    maxHeight: '88%',
  },
  orderModalGrabberWrap: { alignItems: 'center', marginBottom: 8 },
  orderModalGrabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E0E0E0',
  },
  orderModalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111',
    marginBottom: 4,
  },
  orderModalSubtitle: {
    fontSize: 14,
    color: MUTED,
    marginBottom: 12,
  },
  orderModalScroll: {
    maxHeight: 360,
  },
  orderModalScrollContent: {
    paddingBottom: 8,
  },
  orderModalCard: {
    backgroundColor: '#FAFAFA',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  orderModalTotals: {
    marginBottom: 8,
  },
  orderModalTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  orderModalTotalRowGrand: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BORDER,
  },
  orderModalTotalLabel: {
    fontSize: 15,
    color: '#444',
  },
  orderModalPromoHint: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#00926E',
  },
  orderModalPromoDisclaimer: {
    marginTop: 10,
    fontSize: 12,
    lineHeight: 17,
    color: '#6B7280',
  },
  orderModalTotalValue: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111',
  },
  orderModalGrandLabel: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111',
  },
  orderModalWalletLabel: {
    marginTop: 10,
    fontSize: 15,
    color: '#444',
  },
  orderModalWalletValue: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: '700',
    color: '#00926E',
  },
  orderModalGrandValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111',
  },
  orderModalSlashWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
  },
  orderModalSlashPrice: {
    fontSize: 14,
    fontWeight: '600',
    color: '#9A9A9A',
    textDecorationLine: 'line-through',
  },
  orderModalContinueBtn: {
    backgroundColor: PRIMARY,
    borderRadius: 7,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 6,
  },
  payBtnDisabled: {
    opacity: 0.6,
  },
  orderModalContinueBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  orderModalCloseLink: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  orderModalCloseLinkText: {
    fontSize: 15,
    fontWeight: '600',
    color: MUTED,
  },
  toastWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    alignItems: 'center',
    zIndex: 50,
  },
  toastBox: {
    maxWidth: '100%',
    backgroundColor: 'rgba(17,17,17,0.95)',
    borderRadius: 7,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  toastText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
});



// type ShippingEstimateInput = {
//   baseShippingFee: number;
//   additionalItemDiscountPercent: number;
//   safetyBufferPercent: number;
//   items: Array<{
//     quantity: number;
//   }>;
// };

// type ShippingEstimateResult = {
//   itemCount: number;
//   baseShippingFee: number;
//   shippingBeforeBuffer: number;
//   safetyBufferAmount: number;
//   estimatedShippingFee: number;
// };

function calculateEstimatedShippingFee(
  input,
) {
  const {
    baseShippingFee,
    additionalItemDiscountPercent,
    safetyBufferPercent,
    items,
  } = input;

  if (!Number.isFinite(baseShippingFee) || baseShippingFee < 0) {
    throw new Error("Invalid base shipping fee");
  }

  if (
    !Number.isFinite(additionalItemDiscountPercent) ||
    additionalItemDiscountPercent < 0 ||
    additionalItemDiscountPercent > 100
  ) {
    throw new Error("Discount must be between 0 and 100");
  }

  if (
    !Number.isFinite(safetyBufferPercent) ||
    safetyBufferPercent < 0
  ) {
    throw new Error("Invalid safety buffer");
  }

  if (
    items.length === 0 ||
    items.some(
      (item) =>
        !Number.isInteger(item.quantity) ||
        item.quantity < 1,
    )
  ) {
    throw new Error("At least one valid item is required");
  }

  const itemCount = items.reduce(
    (total, item) => total + item.quantity,
    0,
  );

  const discountRate = additionalItemDiscountPercent / 100;
  const additionalItemRate = 1 - discountRate;

  // First item pays the full fee.
  // Every additional item pays the discounted fee.
  const shippingBeforeBuffer =
    baseShippingFee *
    (1 + (itemCount - 1) * additionalItemRate);

  const safetyBufferAmount =
    shippingBeforeBuffer * (safetyBufferPercent / 100);

  // Round UP to the next whole naira.
  const estimatedShippingFee = Math.ceil(
    shippingBeforeBuffer + safetyBufferAmount,
  );

  return {
    itemCount,
    baseShippingFee,
    shippingBeforeBuffer,
    safetyBufferAmount,
    estimatedShippingFee,
  };
}

// Example

