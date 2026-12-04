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
import { fetchVendorInvoices } from '../../api/invoices';
import { formatNaira } from '../../utils/formatNaira';
import { invoiceShareUrlFromRow, shareInvoiceLink } from '../../utils/invoiceShare';

const BG = '#F4F5F7';
const TEXT = '#111111';
const MUTED = '#6B7280';
const ICON = '#9CA3AF';
const CARD = '#FFFFFF';
const BORDER = '#E5E7EB';
const BRAND = '#00926E';

/**
 * Vendor invoice list — issued / awaiting payment / paid.
 */
export default function InvoiceListScreen() {
  const [invoices, setInvoices] = useState(/** @type {Array<Record<string, unknown>>} */ ([]));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const rows = await fetchVendorInvoices('all');
      setInvoices(
        (Array.isArray(rows) ? rows : []).filter(
          (row) => String(row.status ?? '').toLowerCase() !== 'requested',
        ),
      );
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
            Invoices you create will show up here with status and payment progress.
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
          const shareUrl = invoiceShareUrlFromRow(item);
          return (
            <View style={styles.row}>
              <Text style={styles.rowTitle}>{String(item.invoice_no ?? `#${item.id}`)}</Text>
              <Text style={styles.rowMeta}>
                {String(item.customer_name ?? 'Customer')} ·{' '}
                {String(item.status ?? '').replace(/_/g, ' ')}
              </Text>
              <Text style={styles.rowTotal}>{formatNaira(Number(item.total) || 0)}</Text>
              {shareUrl ? (
                <>
                  <Text style={styles.rowLink} numberOfLines={1} selectable>
                    {shareUrl}
                  </Text>
                  <TouchableOpacity
                    style={styles.shareBtn}
                    activeOpacity={0.85}
                    onPress={() => {
                      void shareInvoiceLink(item, { forVendor: true });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Share invoice link"
                  >
                    <Icon name="share-outline" size={18} color={BRAND} />
                    <Text style={styles.shareBtnText}>Share link</Text>
                  </TouchableOpacity>
                </>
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
  rowTitle: { fontSize: 16, fontWeight: '700', color: TEXT },
  rowMeta: { marginTop: 4, fontSize: 13, color: MUTED },
  rowTotal: { marginTop: 8, fontSize: 16, fontWeight: '800', color: TEXT },
  rowLink: { marginTop: 10, fontSize: 12, color: BRAND, fontWeight: '600' },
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
