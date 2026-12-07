import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Dropdown } from 'react-native-element-dropdown';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getStorefrontProduct } from '../api/storefront';
import { ProductCardMedia } from './ProductCardMedia';
import { getProductImageUri } from '../utils/productImageUtils';
import { normalizeStorefrontProductDetail } from '../utils/storefrontProductNormalize';
import { formatNaira } from '../utils/formatNaira';
import { DELIVERY_TIMEFRAME_OPTIONS, deliveryTimeLabel } from '../utils/deliveryTime';
import { fetchPromotion } from '../api/buyer';

const BRAND = '#00926E';
const BLACK = '#111111';
const MUTED = '#667781';
const CARD_RADIUS = 7;


/**
 * @param {{
 *   visible: boolean;
 *   sending?: boolean;
 *   destination?: string;
 *   fulfillment?: 'pickup' | 'delivery' | string;
 *   itemAmount?: number;
 *   itemTitle?: string;
 *   itemImage?: string;
 *   productId?: number;
 *   quantity?: number;
 *   items?: Array<{
 *     productId?: number;
 *     title?: string;
 *     itemTitle?: string;
 *     image?: string;
 *     itemImage?: string;
 *     unit?: number;
 *     itemAmount?: number;
 *     qty?: number;
 *     variantLabel?: string;
 *   }>;
 *   onCancel: () => void;
 *   onSubmit: (payload: {
 *     amount: number;
 *     shipping: number;
 *     deliveryTime: string;
 *     destination: string;
 *     productId?: number;
 *     itemTitle?: string;
 *     itemImage?: string;
 *   }) => void | Promise<void>;
 * }} props
 */
export default function ChatInvoiceModal({
  visible,
  sending = false,
  destination = '',
  fulfillment = 'delivery',
  itemAmount = 0,
  itemTitle = '',
  itemImage = '',
  productId = 0,
  quantity = 1,
  items = [],
  lockedPrice = false,
  onCancel,
  onSubmit,
}) {
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('');
  const [shipping, setShipping] = useState('');
  const [deliveryTime, setDeliveryTime] = useState('');
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [promoName, setPromoName] = useState('');
  const [productSnap, setProductSnap] = useState(
    /** @type {{ title: string; image: string; price: number; productId: number }} */ ({
      title: String(itemTitle ?? '').trim(),
      image: String(itemImage ?? '').trim(),
      price: Number(itemAmount) || 0,
      productId: Number(productId) || 0,
    }),
  );
  const isPickup = String(fulfillment ?? '').trim().toLowerCase() === 'pickup';
  const dest = String(destination ?? '').trim();
  const lineItems = (Array.isArray(items) ? items : [])
    .map((row) => ({
      productId: Number(row.productId) || 0,
      title: String(row.title ?? row.itemTitle ?? '').trim(),
      image: String(row.image ?? row.itemImage ?? '').trim(),
      unit: Number(row.unit ?? row.itemAmount ?? row.unitPrice) || 0,
      qty: Math.max(1, Number(row.qty) || 1),
      variantLabel: String(row.variantLabel ?? '').trim(),
    }))
    .filter((row) => row.title || row.image || row.unit > 0);
  const displayLines =
    lineItems.length > 0
      ? lineItems
      : productSnap.title || productSnap.image || productSnap.price > 0
        ? [
            {
              productId: productSnap.productId,
              title: productSnap.title,
              image: productSnap.image,
              unit: productSnap.price,
              qty: Math.max(1, Number(quantity) || 1),
              variantLabel: '',
            },
          ]
        : [];
  const merchandiseTotal = displayLines.reduce(
    (sum, row) => sum + row.unit * row.qty,
    0,
  );

  useEffect(() => {
    if (!visible) return;
    setShipping(isPickup ? '0' : '');
    setDeliveryTime('');
    const fallback = {
      title: String(itemTitle ?? '').trim(),
      image: String(itemImage ?? '').trim(),
      price: Number(itemAmount) || 0,
      productId: Number(productId) || 0,
    };
    setProductSnap(fallback);
    const listed = (Array.isArray(items) ? items : []).map((row) => ({
      unit: Number(row.unit ?? row.itemAmount ?? row.unitPrice) || 0,
      qty: Math.max(1, Number(row.qty) || 1),
    }));
    const listedTotal = listed.reduce((sum, row) => sum + row.unit * row.qty, 0);
    const multi = listed.length > 1;
    setAmount(
      String(
        multi
          ? listedTotal
          : listed.length === 1
            ? listed[0].unit
            : fallback.price || '',
      ),
    );
    const pid = fallback.productId;
    if (multi || lockedPrice || !(pid > 0)) return undefined;
    let cancelled = false;
    void getStorefrontProduct(pid)
      .then((data) => {
        const detail = normalizeStorefrontProductDetail(data);
        if (!detail || cancelled) return;
        const price = Number(detail.price) || fallback.price;
        const title = String(detail.name ?? fallback.title).trim() || fallback.title;
        const image = String(getProductImageUri(detail) ?? fallback.image).trim();
        const next = { title, image, price, productId: pid };
        setProductSnap(next);
        if (price > 0) setAmount(String(price));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, itemAmount, itemTitle, itemImage, productId, lockedPrice, items, isPickup]);

  useEffect(() => {
    if (!visible) return undefined;
    const goods = merchandiseTotal > 0
      ? merchandiseTotal
      : Number(String(amount).replace(/,/g, '').trim()) || Number(itemAmount) || 0;
    if (!(goods > 0)) {
      setPromoDiscount(0);
      setPromoName('');
      return undefined;
    }
    let cancelled = false;
    fetchPromotion(goods)
      .then((promo) => {
        if (cancelled) return;
        setPromoDiscount(Math.max(0, Number(promo.discount) || 0));
        setPromoName(String(promo.name || '').trim());
      })
      .catch(() => {
        if (!cancelled) {
          setPromoDiscount(0);
          setPromoName('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [visible, merchandiseTotal, amount, itemAmount]);

  const submit = () => {
    if (sending) return;
    const nextAmount = Number(String(amount).replace(/,/g, '').trim());
    const nextShipping = isPickup
      ? 0
      : Number(String(shipping).replace(/,/g, '').trim());
    const nextDelivery = String(deliveryTime).trim();
    if (!(nextAmount > 0)) {
      Alert.alert('Price unavailable', 'This product has no price yet. Set a price on the product first.');
      return;
    }
    if (!isPickup && (!Number.isFinite(nextShipping) || nextShipping < 0 || !String(shipping).trim())) {
      Alert.alert('Shipping required', 'Enter the shipping fee.');
      return;
    }
    if (!nextDelivery) {
      Alert.alert(
        isPickup ? 'Ready time required' : 'Delivery time required',
        isPickup
          ? 'Select when the order will be ready for pickup.'
          : 'Select how long delivery will take.',
      );
      return;
    }
    void onSubmit({
      amount: nextAmount,
      shipping: nextShipping,
      deliveryTime: deliveryTimeLabel(nextDelivery) || nextDelivery,
      deliveryTimeKey: nextDelivery,
      destination: dest,
      fulfillment: isPickup ? 'pickup' : 'delivery',
      productId: displayLines[0]?.productId || productSnap.productId || undefined,
      itemTitle: displayLines[0]?.title || productSnap.title || undefined,
      itemImage: displayLines[0]?.image || productSnap.image || undefined,
      items: displayLines.map((row) => ({
        productId: row.productId || undefined,
        itemTitle: row.title || undefined,
        itemImage: row.image || undefined,
        itemAmount: row.unit,
        qty: row.qty,
        variantLabel: row.variantLabel || undefined,
      })),
      merchandiseTotal,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onCancel} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Checkout invoice</Text>
          <Text style={styles.hint}>
            {isPickup ? (
              dest ? (
                <>
                  Buyer will pick up at{' '}
                  <Text style={styles.hintPlace}>“{dest.replace(/,\s*\d{4,}\s*$/, '')}”</Text>
                  . Shipping fee is ₦0.
                </>
              ) : (
                'Buyer chose pickup. Shipping fee is ₦0.'
              )
            ) : dest ? (
              <>
                How much will you charge to ship to{' '}
                <Text style={styles.hintPlace}>“{dest.replace(/,\s*\d{4,}\s*$/, '')}”</Text>?
              </>
            ) : (
              'Buyer has not shared a shipping address yet.'
            )}
          </Text>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {displayLines.map((row, idx) => (
              <View
                key={`${row.productId || row.title || 'item'}-${idx}`}
                style={styles.productCard}
              >
                <ProductCardMedia uri={row.image} style={styles.productThumb} />
                <View style={styles.productCopy}>
                  <Text style={styles.productTitle} numberOfLines={2}>
                    {row.title || 'Product'}
                  </Text>
                  {row.variantLabel ? (
                    <Text style={styles.productQty}>{row.variantLabel}</Text>
                  ) : null}
                  {row.unit > 0 ? (
                    <Text style={styles.productPrice}>
                      {row.qty > 1
                        ? `Qty ${row.qty} · ${formatNaira(row.unit)} each`
                        : formatNaira(row.unit)}
                    </Text>
                  ) : (
                    <Text style={styles.productQty}>Qty {row.qty}</Text>
                  )}
                </View>
              </View>
            ))}
            {displayLines.length > 1 && merchandiseTotal > 0 ? (
              <Text style={styles.subtotal}>Items {formatNaira(merchandiseTotal)}</Text>
            ) : null}
            {promoDiscount > 0 ? (
              <View style={styles.promoBlock}>
                <View style={styles.promoSlashRow}>
                  <Text style={styles.promoNow}>
                    {formatNaira(Math.max(0, (merchandiseTotal || Number(itemAmount) || 0) - promoDiscount))}
                  </Text>
                  <Text style={styles.promoSlash}>
                    {formatNaira(merchandiseTotal || Number(itemAmount) || 0)}
                  </Text>
                </View>
                <Text style={styles.promoLine}>
                  {promoName ? `Discount (${promoName})` : 'Discount'} −{formatNaira(promoDiscount)}
                </Text>
              </View>
            ) : null}
            {isPickup ? (
              <>
                <Text style={styles.label}>Shipping (₦)</Text>
                <TextInput
                  style={[styles.input, styles.inputLocked]}
                  value="0"
                  editable={false}
                  placeholderTextColor={MUTED}
                />
                <Text style={styles.lockedHint}>Pickup orders have no shipping fee.</Text>
              </>
            ) : (
              <>
                <Text style={styles.label}>Shipping (₦)</Text>
                <TextInput
                  style={styles.input}
                  value={shipping}
                  onChangeText={setShipping}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={MUTED}
                />
              </>
            )}
            <Text style={styles.label}>{isPickup ? 'Ready for pickup' : 'Delivery time'}</Text>
            <Dropdown
              style={styles.dropdown}
              containerStyle={styles.dropdownList}
              placeholderStyle={styles.dropdownPlaceholder}
              selectedTextStyle={styles.dropdownSelected}
              itemTextStyle={styles.dropdownItem}
              data={DELIVERY_TIMEFRAME_OPTIONS}
              labelField="label"
              valueField="value"
              placeholder={isPickup ? 'Select ready time' : 'Select delivery time'}
              value={deliveryTime || null}
              maxHeight={260}
              dropdownPosition="top"
              onChange={(item) => setDeliveryTime(String(item?.value ?? ''))}
            />
          </ScrollView>
          <View style={styles.actions}>
            <Pressable onPress={onCancel} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={submit}
              disabled={sending}
              style={[styles.sendBtn, sending ? styles.sendBtnDisabled : null]}
            >
              {sending ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.sendText}>Send</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    paddingHorizontal: 16,
    paddingTop: 10,
    maxHeight: '88%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E0E0E0',
    marginBottom: 12,
  },
  title: { fontSize: 18, fontWeight: '800', color: BRAND },
  hint: { marginTop: 6, marginBottom: 8, fontSize: 14, lineHeight: 20, color: BLACK, fontWeight: '600' },
  hintPlace: { fontWeight: '800', color: BRAND },
  body: { paddingBottom: 8 },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F3F8F6',
    borderRadius: CARD_RADIUS,
    borderWidth: 1,
    borderColor: '#D7E8E2',
    padding: 8,
    marginBottom: 8,
  },
  productThumb: {
    width: 56,
    height: 56,
    borderRadius: CARD_RADIUS,
    backgroundColor: '#E8EEEB',
  },
  productCopy: { flex: 1, minWidth: 0 },
  productTitle: { fontSize: 15, fontWeight: '700', color: BLACK },
  productPrice: { marginTop: 4, fontSize: 14, fontWeight: '700', color: BRAND },
  productQty: { marginTop: 2, fontSize: 12, fontWeight: '600', color: MUTED },
  subtotal: {
    marginBottom: 4,
    fontSize: 14,
    fontWeight: '800',
    color: BLACK,
    textAlign: 'right',
  },
  promoBlock: {
    marginBottom: 8,
    alignItems: 'flex-end',
  },
  promoSlashRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  promoNow: {
    fontSize: 16,
    fontWeight: '800',
    color: BLACK,
  },
  promoSlash: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9A9A9A',
    textDecorationLine: 'line-through',
  },
  promoLine: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '700',
    color: BRAND,
    textAlign: 'right',
  },
  label: { marginTop: 8, marginBottom: 6, fontSize: 12, fontWeight: '700', color: BRAND },
  input: {
    height: 44,
    borderRadius: CARD_RADIUS,
    borderWidth: 1,
    borderColor: '#D7E8E2',
    backgroundColor: '#F3F8F6',
    paddingHorizontal: 12,
    fontSize: 15,
    color: BLACK,
  },
  inputLocked: {
    color: MUTED,
    backgroundColor: '#EEF2F0',
  },
  lockedHint: {
    marginTop: 6,
    fontSize: 12,
    color: MUTED,
    fontWeight: '600',
  },
  dropdown: {
    height: 44,
    borderRadius: CARD_RADIUS,
    borderWidth: 1,
    borderColor: '#D7E8E2',
    backgroundColor: '#F3F8F6',
    paddingHorizontal: 12,
  },
  dropdownList: {
    borderRadius: CARD_RADIUS,
    borderColor: '#D7E8E2',
  },
  dropdownPlaceholder: {
    fontSize: 15,
    color: MUTED,
  },
  dropdownSelected: {
    fontSize: 15,
    color: BLACK,
  },
  dropdownItem: {
    fontSize: 15,
    color: BLACK,
  },
  actions: { marginTop: 12, flexDirection: 'row', gap: 8 },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: CARD_RADIUS,
    borderWidth: 1,
    borderColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  cancelText: { fontSize: 15, fontWeight: '700', color: BRAND },
  sendBtn: {
    flex: 1,
    height: 44,
    borderRadius: CARD_RADIUS,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  sendBtnDisabled: { opacity: 0.88 },
});
