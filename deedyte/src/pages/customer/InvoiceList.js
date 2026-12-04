import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import { fetchBuyerInvoices } from '../../api/invoices';
import { formatNaira } from '../../utils/formatNaira';
import { formatShippingAddress } from '../../utils/shippingAddress';
import { invoiceShareUrlFromRow, shareInvoiceLink } from '../../utils/invoiceShare';

const BG = '#F4F5F7';
const TEXT = '#111111';
const MUTED = '#6B7280';
const ICON = '#9CA3AF';
const CARD = '#FFFFFF';
const BORDER = '#E5E7EB';
const BRAND = '#00926E';

function statusLabel(status) {
  const s = String(status ?? '').toLowerCase();
  if (s === 'requested') return 'Waiting on vendor';
  if (s === 'awaiting_payment') return 'Ready to pay';
  if (s === 'paid') return 'Paid';
  if (s === 'cancelled') return 'Cancelled';
  if (s === 'declined') return 'Declined';
  return s || 'Invoice';
}

/**
 * Customer invoice list — pending requests and invoices ready for payment.
 */
export default function InvoiceListScreen({ navigation }) {
  const [invoices, setInvoices] = useState(/** @type {Array<Record<string, unknown>>} */ ([]));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const rows = await fetchBuyerInvoices();
      setInvoices(Array.isArray(rows) ? rows : []);
    } catch {
      setInvoices([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const openPay = useCallback(
    (invoice) => {
      const status = String(invoice?.status ?? '').toLowerCase();
      if (status !== 'awaiting_payment') {
        navigation.navigate('InvoiceDetail', { invoiceId: invoice.id });
        return;
      }
      const items = Array.isArray(invoice.items) ? invoice.items : [];
      const shopId = Number(invoice.shop_id) || 0;
      const checkoutLines = (items.length
        ? items
        : [
            {
              title: 'Invoice items',
              unit: Number(invoice.merchandise_total) || 0,
              qty: 1,
            },
          ]
      ).map((row, idx) => ({
        key: `tab-invoice-${invoice.id}-${idx}`,
        title: String(row.title ?? row.itemTitle ?? 'Item').trim() || 'Item',
        image: String(row.image ?? row.itemImage ?? '').trim(),
        unitPrice: Number(row.unit ?? row.itemAmount ?? row.unitPrice) || 0,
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
    },
    [navigation],
  );

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={BRAND} />
      </View>
    );
  }

  if (!invoices.length) {
    return (
      <View style={styles.centered}>
        <View style={styles.empty}>
          <Icon name="document-text-outline" size={40} color={ICON} />
          <Text style={styles.title}>No invoices yet</Text>
          <Text style={styles.body}>
            Invoices you request or receive from vendors will show up here.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={invoices}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={BRAND} />
        }
        renderItem={({ item }) => {
          const status = String(item.status ?? '').toLowerCase();
          const canPay = status === 'awaiting_payment';
          const shareUrl = invoiceShareUrlFromRow(item);
          return (
            <View style={styles.row}>
              <TouchableOpacity
                style={styles.rowMain}
                activeOpacity={0.85}
                onPress={() => openPay(item)}
              >
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>{String(item.invoice_no ?? `#${item.id}`)}</Text>
                  <Text style={styles.rowMeta}>
                    {String(item.shop_name ?? (status === 'requested' ? 'Unclaimed' : 'Shop'))} ·{' '}
                    {statusLabel(status)}
                  </Text>
                  <Text style={styles.rowAddr} numberOfLines={1}>
                    {formatShippingAddress(item.shipping_address, '')}
                  </Text>
                  {shareUrl ? (
                    <Text style={styles.rowLink} numberOfLines={1} selectable>
                      {shareUrl}
                    </Text>
                  ) : null}
                  {canPay ? (
                    <Text style={styles.rowTotal}>{formatNaira(Number(item.total) || 0)}</Text>
                  ) : null}
                </View>
                {canPay ? (
                  <View style={styles.payChip}>
                    <Text style={styles.payChipText}>Pay</Text>
                  </View>
                ) : (
                  <Icon name="chevron-forward" size={20} color={ICON} />
                )}
              </TouchableOpacity>
              {shareUrl ? (
                <TouchableOpacity
                  style={styles.shareBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    void shareInvoiceLink(item);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Share invoice link"
                >
                  <Icon name="share-outline" size={18} color={BRAND} />
                  <Text style={styles.shareBtnText}>Share link</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        }}
      />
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
    paddingHorizontal: 32,
  },
  empty: { alignItems: 'center', maxWidth: 280 },
  title: {
    marginTop: 16,
    fontSize: 18,
    fontWeight: '700',
    color: TEXT,
    textAlign: 'center',
  },
  body: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 20,
    color: MUTED,
    textAlign: 'center',
  },
  list: { padding: 16, paddingBottom: 32 },
  row: {
    backgroundColor: CARD,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 14,
    marginBottom: 12,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowBody: { flex: 1, minWidth: 0, marginRight: 10 },
  rowTitle: { fontSize: 16, fontWeight: '700', color: TEXT },
  rowMeta: { marginTop: 4, fontSize: 13, color: MUTED },
  rowAddr: { marginTop: 4, fontSize: 12, color: MUTED },
  rowLink: { marginTop: 8, fontSize: 12, color: BRAND, fontWeight: '600' },
  rowTotal: { marginTop: 8, fontSize: 16, fontWeight: '800', color: TEXT },
  payChip: {
    backgroundColor: BRAND,
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  payChipText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  shareBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BORDER,
    paddingTop: 12,
  },
  shareBtnText: {
    color: BRAND,
    fontSize: 14,
    fontWeight: '700',
  },
});
