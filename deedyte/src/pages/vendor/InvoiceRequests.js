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
import { formatShippingAddress } from '../../utils/shippingAddress';
import { fetchVendorInvoices } from '../../api/invoices';
import { invoiceShareUrlFromRow, shareInvoiceLink } from '../../utils/invoiceShare';

const BG = '#F4F5F7';
const TEXT = '#111111';
const MUTED = '#6B7280';
const ICON = '#9CA3AF';
const CARD = '#FFFFFF';
const BORDER = '#E5E7EB';
const BRAND = '#00926E';

/**
 * Pending customer invoice requests. Vendor creates an invoice only from a request.
 */
export default function InvoiceRequestsScreen({ navigation }) {
  const [requests, setRequests] = useState(/** @type {Array<Record<string, unknown>>} */ ([]));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const rows = await fetchVendorInvoices('requested');
      setRequests(Array.isArray(rows) ? rows : []);
    } catch {
      setRequests([]);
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
      <View style={styles.root}>
        <ActivityIndicator color={BRAND} />
      </View>
    );
  }

  if (!requests.length) {
    return (
      <View style={styles.root}>
        <View style={styles.empty}>
          <Icon name="document-text-outline" size={40} color={ICON} />
          <Text style={styles.title}>No invoice requests yet</Text>
          <Text style={styles.body}>
            Customers share an invoice link with you. Open that link to claim the request, add items,
            shipping fee, and delivery time.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.rootList}>
      <FlatList
        data={requests}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={BRAND} />
        }
        renderItem={({ item }) => {
          const name = String(item?.customer_name ?? item?.customer?.name ?? 'Customer').trim() || 'Customer';
          const address = formatShippingAddress(
            item?.shipping_address ?? item?.shippingAddress,
            'No shipping address',
          );
          const shopName = String(item?.shop_name ?? '').trim();
          const shareUrl = invoiceShareUrlFromRow(item);
          return (
            <View style={styles.row}>
              <TouchableOpacity
                style={styles.rowMain}
                activeOpacity={0.85}
                onPress={() =>
                  navigation.navigate('CreateInvoice', {
                    request: {
                      id: item.id,
                      shareToken: item.share_token,
                      customer: {
                        name,
                        phone: String(item?.customer_phone ?? ''),
                        email: String(item?.customer_email ?? ''),
                      },
                      shippingAddress: item?.shipping_address ?? item?.shippingAddress ?? {},
                      shopId: item?.shop_id,
                      shopName,
                      invoiceNo: item?.invoice_no,
                    },
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={`Create invoice for ${name}`}
              >
                <View style={styles.rowIcon}>
                  <Icon name="person-outline" size={22} color={BRAND} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {name}
                  </Text>
                  {shopName ? (
                    <Text style={styles.rowShop} numberOfLines={1}>
                      {shopName}
                    </Text>
                  ) : null}
                  <Text style={styles.rowDesc} numberOfLines={2}>
                    {address}
                  </Text>
                  {shareUrl ? (
                    <Text style={styles.rowLink} numberOfLines={1} selectable>
                      {shareUrl}
                    </Text>
                  ) : null}
                </View>
                <Icon name="chevron-forward" size={20} color={ICON} />
              </TouchableOpacity>
              {shareUrl ? (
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
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BG,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  empty: {
    alignItems: 'center',
    maxWidth: 280,
  },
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
  rootList: {
    flex: 1,
    backgroundColor: BG,
  },
  list: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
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
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 7,
    backgroundColor: '#E8F6F1',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: TEXT,
  },
  rowShop: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    color: BRAND,
  },
  rowDesc: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: MUTED,
  },
  rowLink: {
    marginTop: 6,
    fontSize: 12,
    color: BRAND,
    fontWeight: '600',
  },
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
