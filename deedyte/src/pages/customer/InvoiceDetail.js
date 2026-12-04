import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchBuyerInvoice } from '../../api/invoices';
import { formatNaira } from '../../utils/formatNaira';
import { formatShippingAddress } from '../../utils/shippingAddress';
import { invoiceShareUrlFromRow, shareInvoiceLink } from '../../utils/invoiceShare';

const BG = '#F4F5F7';
const TEXT = '#111111';
const MUTED = '#6B7280';
const BRAND = '#00926E';

export default function InvoiceDetailScreen({ navigation }) {
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const invoiceId = Number(route?.params?.invoiceId) || 0;
  const [invoice, setInvoice] = useState(/** @type {Record<string, unknown> | null} */ (null));
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      if (!invoiceId) {
        setLoading(false);
        setInvoice(null);
        return undefined;
      }
      setLoading(true);
      fetchBuyerInvoice(invoiceId)
        .then((row) => {
          if (!cancelled) setInvoice(row);
        })
        .catch(() => {
          if (!cancelled) setInvoice(null);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [invoiceId]),
  );

  const onPay = useCallback(() => {
    if (!invoice) return;
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const shopId = Number(invoice.shop_id) || 0;
    const checkoutLines = items.map((row, idx) => ({
      key: `tab-invoice-${invoice.id}-${idx}`,
      title: String(row.title ?? 'Item').trim() || 'Item',
      image: String(row.image ?? '').trim(),
      unitPrice: Number(row.unit) || 0,
      qty: Math.max(1, Number(row.qty) || 1),
      shop_id: shopId || undefined,
      productId: Number(row.productId) || undefined,
      inventoryId: Number(row.inventoryId) || undefined,
      variantLabel: String(row.variantLabel ?? '').trim(),
    }));
    navigation.navigate('Cart-checkout', {
      checkoutSource: 'chat_invoice',
      checkoutNonce: Date.now(),
      tabInvoiceId: invoice.id,
      invoiceShipping: Number(invoice.shipping_fee) || 0,
      invoiceDeliveryTime: String(invoice.delivery_time ?? ''),
      invoiceShippingAddress: invoice.shipping_address,
      checkoutLines,
    });
  }, [invoice, navigation]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={BRAND} />
      </View>
    );
  }

  if (!invoice) {
    return (
      <View style={styles.centered}>
        <Text style={styles.muted}>Invoice not found.</Text>
      </View>
    );
  }

  const status = String(invoice.status ?? '').toLowerCase();
  const canPay = status === 'awaiting_payment';
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const shareUrl = invoiceShareUrlFromRow(invoice);

  return (
    <View style={[styles.root, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.no}>{String(invoice.invoice_no ?? '')}</Text>
        <Text style={styles.meta}>
          {String(invoice.shop_name ?? 'Shop')} · {status.replace(/_/g, ' ')}
        </Text>
        <Text style={styles.section}>Ship to</Text>
        <Text style={styles.body}>{formatShippingAddress(invoice.shipping_address)}</Text>
        {shareUrl ? (
          <>
            <Text style={styles.section}>Share link</Text>
            <Text style={styles.link} selectable>
              {shareUrl}
            </Text>
            <TouchableOpacity
              style={styles.shareBtn}
              activeOpacity={0.85}
              onPress={() => {
                void shareInvoiceLink(invoice);
              }}
              accessibilityRole="button"
              accessibilityLabel="Share invoice link"
            >
              <Icon name="share-outline" size={18} color={BRAND} />
              <Text style={styles.shareBtnText}>Share link</Text>
            </TouchableOpacity>
          </>
        ) : null}
        {items.length ? (
          <>
            <Text style={styles.section}>Items</Text>
            {items.map((row, idx) => (
              <View key={`${row.id ?? idx}`} style={styles.itemRow}>
                <Text style={styles.itemTitle}>
                  {String(row.title ?? 'Item')} × {Math.max(1, Number(row.qty) || 1)}
                </Text>
                <Text style={styles.itemPrice}>
                  {formatNaira((Number(row.unit) || 0) * Math.max(1, Number(row.qty) || 1))}
                </Text>
              </View>
            ))}
          </>
        ) : null}
        {status !== 'requested' ? (
          <>
            <Text style={styles.section}>Totals</Text>
            <Text style={styles.body}>Shipping {formatNaira(Number(invoice.shipping_fee) || 0)}</Text>
            {invoice.delivery_time ? (
              <Text style={styles.body}>Delivery {String(invoice.delivery_time)}</Text>
            ) : null}
            <Text style={styles.total}>{formatNaira(Number(invoice.total) || 0)}</Text>
          </>
        ) : (
          <Text style={[styles.body, { marginTop: 16 }]}>
            Waiting for the vendor to add items, shipping fee, and delivery time.
          </Text>
        )}
      </ScrollView>
      {canPay ? (
        <TouchableOpacity style={styles.payBtn} activeOpacity={0.85} onPress={onPay}>
          <Text style={styles.payBtnText}>Pay now</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  centered: {
    flex: 1,
    backgroundColor: BG,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  muted: { color: MUTED, fontSize: 15 },
  scroll: { padding: 20, paddingBottom: 24 },
  no: { fontSize: 22, fontWeight: '800', color: TEXT },
  meta: { marginTop: 6, fontSize: 14, color: MUTED },
  section: {
    marginTop: 22,
    marginBottom: 8,
    fontSize: 13,
    fontWeight: '700',
    color: MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  body: { fontSize: 15, lineHeight: 22, color: TEXT },
  link: { fontSize: 14, lineHeight: 20, color: BRAND, fontWeight: '600' },
  shareBtn: {
    marginTop: 12,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#E8F6F1',
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  shareBtnText: { color: BRAND, fontSize: 14, fontWeight: '700' },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E5E7EB',
  },
  itemTitle: { flex: 1, fontSize: 15, color: TEXT },
  itemPrice: { fontSize: 15, fontWeight: '700', color: TEXT },
  total: { marginTop: 12, fontSize: 20, fontWeight: '800', color: TEXT },
  payBtn: {
    marginHorizontal: 20,
    backgroundColor: BRAND,
    borderRadius: 7,
    alignItems: 'center',
    paddingVertical: 16,
  },
  payBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
});
