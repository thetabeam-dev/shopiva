import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dropdown } from 'react-native-element-dropdown';
import { useProfile } from '../../context/ProfileContext';
import { formatNaira } from '../../utils/formatNaira';
import { formatShippingAddress } from '../../utils/shippingAddress';
import { DELIVERY_TIMEFRAME_OPTIONS, deliveryTimeLabel } from '../../utils/deliveryTime';
import { fetchVendorInvoiceByToken, issueVendorInvoice } from '../../api/invoices';
import { fetchOwnerShops } from '../../api/shop';
import { useAuth } from '../../hooks/useAuth';

const BRAND = '#00926E';
const BG = '#F3F4F6';
const CARD = '#EEF0F3';
const SURFACE = '#FFFFFF';
const TEXT = '#111111';
const MUTED = '#8A8F98';
const TAX_RATE = 0.1;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatShortDate(date) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[date.getMonth()]} ${pad2(date.getDate())}, ${date.getFullYear()}`;
}

function makeInvoiceNo() {
  const n = Date.now().toString().slice(-9);
  return `#${n}`;
}

/**
 * Vendor Create Invoice — only from a customer invoice request
 * (`route.params.request`: `{ customer, shippingAddress }`).
 */
export default function CreateInvoiceScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const { user } = useProfile();
  const { user: authUser } = useAuth();

  const initialRequest = route?.params?.request ?? null;
  const shareToken = String(
    route?.params?.shareToken ?? initialRequest?.shareToken ?? initialRequest?.share_token ?? '',
  ).trim();
  const [request, setRequest] = useState(initialRequest);
  const [loadingRequest, setLoadingRequest] = useState(Boolean(shareToken && !initialRequest?.customer));
  const [shopId, setShopId] = useState(Number(initialRequest?.shopId ?? initialRequest?.shop_id) || 0);

  const customer = request?.customer ?? null;
  const shippingAddress = request?.shippingAddress ?? null;
  const requestId = Number(request?.id) || 0;
  const hasRequest =
    (requestId > 0 || shareToken) &&
    customer &&
    String(customer.name ?? '').trim() &&
    shippingAddress &&
    typeof shippingAddress === 'object';

  useEffect(() => {
    if (!shareToken || (request?.customer && requestId > 0)) {
      setLoadingRequest(false);
      return;
    }
    let cancelled = false;
    setLoadingRequest(true);
    fetchVendorInvoiceByToken(shareToken)
      .then((invoice) => {
        if (cancelled || !invoice) return;
        setRequest({
          id: invoice.id,
          shareToken: invoice.share_token || shareToken,
          customer: {
            name: String(invoice.customer_name ?? ''),
            phone: String(invoice.customer_phone ?? ''),
            email: String(invoice.customer_email ?? ''),
          },
          shippingAddress: invoice.shipping_address ?? {},
          invoiceNo: invoice.invoice_no,
          shopId: invoice.shop_id,
        });
        if (Number(invoice.shop_id) > 0) setShopId(Number(invoice.shop_id));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingRequest(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shareToken, request?.customer, requestId]);

  useEffect(() => {
    if (shopId > 0) return;
    const uid = Number(authUser?.id ?? user?.id) || 0;
    if (!uid) return;
    let cancelled = false;
    fetchOwnerShops(uid)
      .then((shops) => {
        if (cancelled) return;
        const first = Array.isArray(shops) ? shops[0] : null;
        const id = Number(first?.id ?? first?.shop_id) || 0;
        if (id > 0) setShopId(id);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shopId, authUser?.id, user?.id]);

  const issuedAt = useMemo(() => new Date(), []);
  const dueAt = useMemo(() => {
    const d = new Date(issuedAt);
    d.setDate(d.getDate() + 7);
    return d;
  }, [issuedAt]);
  const [invoiceNo] = useState(() => String(request?.invoiceNo ?? makeInvoiceNo()));
  const [items, setItems] = useState(
    /** @type {{ id: string; title: string; qty: number; unit: number; image?: string }[]} */ ([]),
  );
  const [shippingFee, setShippingFee] = useState('');
  const [deliveryTimeKey, setDeliveryTimeKey] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftQty, setDraftQty] = useState('1');
  const [draftUnit, setDraftUnit] = useState('');
  const [sending, setSending] = useState(false);

  const signature =
    String(user?.displayName ?? user?.fname ?? user?.name ?? 'Vendor').trim() || 'Vendor';

  const clientName = String(customer?.name ?? '').trim();
  const clientPhone = String(customer?.phone ?? '').trim();
  const clientEmail = String(customer?.email ?? '').trim();
  const shipToLabel = formatShippingAddress(shippingAddress, '');

  const subtotal = items.reduce((sum, row) => sum + row.qty * row.unit, 0);
  const tax = Math.round(subtotal * TAX_RATE);
  const shippingAmount = Math.max(0, Number(String(shippingFee).replace(/,/g, '')) || 0);
  const total = subtotal + tax + shippingAmount;

  useEffect(() => {
    if (hasRequest) return;
    Alert.alert(
      'Customer request required',
      'You can only create an invoice from a customer invoice request.',
      [{ text: 'OK', onPress: () => navigation.goBack() }],
    );
  }, [hasRequest, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          style={styles.headerIconBtn}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Download invoice"
          onPress={() => Alert.alert('Download', 'Invoice download will be available after you send it.')}
        >
          <Icon name="download-outline" size={20} color={TEXT} />
        </TouchableOpacity>
      ),
    });
  }, [navigation]);

  const openAddItem = useCallback(() => {
    setDraftTitle('');
    setDraftQty('1');
    setDraftUnit('');
    setAddOpen(true);
  }, []);

  const saveDraftItem = useCallback(() => {
    const title = String(draftTitle).trim();
    const qty = Math.max(1, Math.floor(Number(String(draftQty).replace(/,/g, '')) || 0));
    const unit = Number(String(draftUnit).replace(/,/g, ''));
    if (!title) {
      Alert.alert('Item name', 'Enter a name for this line item.');
      return;
    }
    if (!Number.isFinite(unit) || unit <= 0) {
      Alert.alert('Price', 'Enter a valid unit price.');
      return;
    }
    setItems(prev => [
      ...prev,
      {
        id: `line_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title,
        qty,
        unit,
      },
    ]);
    setAddOpen(false);
  }, [draftTitle, draftQty, draftUnit]);

  const removeItem = useCallback((id) => {
    setItems(prev => prev.filter(row => row.id !== id));
  }, []);

  const onSend = useCallback(async () => {
    if (sending || !hasRequest) return;
    if (!items.length) {
      Alert.alert('Add items', 'Add at least one item before sending the invoice.');
      return;
    }
    if (!Number.isFinite(shippingAmount) || shippingAmount < 0) {
      Alert.alert('Shipping fee', 'Enter a valid shipping fee (0 or more).');
      return;
    }
    if (!deliveryTimeKey) {
      Alert.alert('Delivery time', 'Select a delivery timeframe.');
      return;
    }
    const deliveryTime = deliveryTimeLabel(deliveryTimeKey) || deliveryTimeKey;
    setSending(true);
    try {
      const issued = await issueVendorInvoice(requestId || '0', {
        items: items.map((row) => ({
          title: row.title,
          qty: row.qty,
          unit: row.unit,
          image: row.image,
        })),
        shippingFee: shippingAmount,
        deliveryTime,
        deliveryTimeKey,
        shopId: shopId || undefined,
        shareToken: shareToken || undefined,
      });
      Alert.alert(
        'Invoice sent',
        `No. ${issued?.invoice_no ?? invoiceNo}\nTotal ${formatNaira(Number(issued?.total) || total)}\n\n${clientName} has been notified to pay.`,
        [{ text: 'OK', onPress: () => navigation.goBack() }],
      );
    } catch (err) {
      Alert.alert('Could not send', err instanceof Error ? err.message : 'Failed to issue invoice.');
    } finally {
      setSending(false);
    }
  }, [
    sending,
    hasRequest,
    items,
    shippingAmount,
    deliveryTimeKey,
    requestId,
    shopId,
    shareToken,
    invoiceNo,
    total,
    clientName,
    navigation,
  ]);

  if (loadingRequest) {
    return <View style={styles.root} />;
  }

  if (!hasRequest) {
    return <View style={styles.root} />;
  }

  return (
    <View style={[styles.root, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionLabel}>Client</Text>
          <View style={styles.infoCard}>
            <Text style={styles.infoName}>{clientName}</Text>
            {clientPhone ? <Text style={styles.infoLine}>{clientPhone}</Text> : null}
            {clientEmail ? <Text style={styles.infoLine}>{clientEmail}</Text> : null}
          </View>

          <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>Ship to</Text>
          <View style={styles.infoCard}>
            <Text style={styles.infoLine}>{shipToLabel || 'No shipping address on this request.'}</Text>
          </View>

          <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>Details</Text>
          <View style={styles.detailsCard}>
            <View style={styles.detailsLeft}>
              <Text style={styles.invoiceNo}>No. {invoiceNo}</Text>
              <Text style={styles.invoiceDate}>{formatShortDate(issuedAt)}</Text>
              <Text style={styles.dueOn}>Due on {formatShortDate(dueAt)}</Text>
            </View>
            <View style={styles.detailsRight}>
              <Text style={styles.signatureLabel}>Signature</Text>
              <Text style={styles.signatureValue} numberOfLines={2}>
                {signature}
              </Text>
            </View>
          </View>

          <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>Items</Text>
          <View style={styles.itemsCard}>
            {items.length === 0 ? (
              <Text style={styles.emptyItems}>No items yet. Tap Add Item to build this invoice.</Text>
            ) : (
              items.map((row, index) => {
                const lineTotal = row.qty * row.unit;
                return (
                  <View
                    key={row.id}
                    style={[styles.itemRow, index === items.length - 1 && styles.itemRowLast]}
                  >
                    <View style={styles.itemThumb}>
                      {row.image ? (
                        <Image source={{ uri: row.image }} style={styles.itemThumbImage} />
                      ) : (
                        <Icon name="cube-outline" size={22} color={MUTED} />
                      )}
                    </View>
                    <View style={styles.itemBody}>
                      <Text style={styles.itemTitle} numberOfLines={1}>
                        {row.title}
                      </Text>
                      <Text style={styles.itemMeta}>
                        QTY {row.qty}*{formatNaira(row.unit).replace(/^₦/, '')}
                      </Text>
                    </View>
                    <Text style={styles.itemAmount}>{formatNaira(lineTotal)}</Text>
                    <TouchableOpacity
                      style={styles.itemRemove}
                      hitSlop={8}
                      onPress={() => removeItem(row.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${row.title}`}
                    >
                      <Icon name="close" size={16} color={MUTED} />
                    </TouchableOpacity>
                  </View>
                );
              })
            )}

            <TouchableOpacity
              style={styles.addItemBtn}
              activeOpacity={0.85}
              onPress={openAddItem}
              accessibilityRole="button"
              accessibilityLabel="Add item"
            >
              <Icon name="arrow-up-circle" size={18} color="#FFFFFF" />
              <Text style={styles.addItemBtnText}>Add Item</Text>
            </TouchableOpacity>

            <View style={styles.totalsBlock}>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Subtotal</Text>
                <Text style={styles.totalValue}>{formatNaira(subtotal)}</Text>
              </View>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Tax (10%)</Text>
                <Text style={styles.totalValue}>{formatNaira(tax)}</Text>
              </View>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Shipping</Text>
                <Text style={styles.totalValue}>{formatNaira(shippingAmount)}</Text>
              </View>
              <View style={[styles.totalRow, styles.totalRowLast]}>
                <Text style={styles.totalLabelStrong}>Total</Text>
                <Text style={styles.totalValueStrong}>{formatNaira(total)}</Text>
              </View>
            </View>
          </View>

          <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>Shipping & delivery</Text>
          <View style={styles.infoCard}>
            <Text style={styles.fieldLabel}>Shipping fee (₦)</Text>
            <TextInput
              style={styles.input}
              value={shippingFee}
              onChangeText={setShippingFee}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={MUTED}
              editable={!sending}
            />
            <Text style={styles.fieldLabel}>Delivery time</Text>
            <Dropdown
              style={styles.dropdown}
              placeholderStyle={styles.dropdownPlaceholder}
              selectedTextStyle={styles.dropdownSelected}
              data={DELIVERY_TIMEFRAME_OPTIONS}
              labelField="label"
              valueField="value"
              placeholder="Select delivery timeframe"
              value={deliveryTimeKey || null}
              onChange={(item) => setDeliveryTimeKey(String(item?.value ?? ''))}
              disable={sending}
            />
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity
            style={[styles.sendBtn, sending && styles.sendBtnDisabled]}
            activeOpacity={0.85}
            disabled={sending}
            onPress={onSend}
            accessibilityRole="button"
            accessibilityLabel="Send invoice"
          >
            <Text style={styles.sendBtnText}>{sending ? 'Sending…' : 'Send'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setAddOpen(false)} />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalSheetWrap}
        >
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <Text style={styles.modalTitle}>Add Item</Text>
            <Text style={styles.fieldLabel}>Name</Text>
            <TextInput
              style={styles.input}
              value={draftTitle}
              onChangeText={setDraftTitle}
              placeholder="Item name"
              placeholderTextColor={MUTED}
            />
            <View style={styles.fieldRow}>
              <View style={styles.fieldHalf}>
                <Text style={styles.fieldLabel}>Qty</Text>
                <TextInput
                  style={styles.input}
                  value={draftQty}
                  onChangeText={setDraftQty}
                  keyboardType="number-pad"
                  placeholder="1"
                  placeholderTextColor={MUTED}
                />
              </View>
              <View style={styles.fieldHalf}>
                <Text style={styles.fieldLabel}>Unit price (₦)</Text>
                <TextInput
                  style={styles.input}
                  value={draftUnit}
                  onChangeText={setDraftUnit}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={MUTED}
                />
              </View>
            </View>
            <TouchableOpacity style={styles.modalSaveBtn} activeOpacity={0.85} onPress={saveDraftItem}>
              <Text style={styles.modalSaveBtnText}>Add to invoice</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: {
    flex: 1,
    backgroundColor: BG,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E8EAED',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
  },
  sectionLabel: {
    fontSize: 22,
    fontWeight: '800',
    color: TEXT,
    marginBottom: 12,
  },
  sectionLabelSpaced: {
    marginTop: 22,
  },
  infoCard: {
    backgroundColor: CARD,
    borderRadius: 7,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  infoName: {
    fontSize: 17,
    fontWeight: '700',
    color: TEXT,
    marginBottom: 4,
  },
  infoLine: {
    fontSize: 14,
    lineHeight: 20,
    color: MUTED,
  },
  dropdown: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    backgroundColor: '#FAFAFA',
    marginBottom: 4,
  },
  dropdownPlaceholder: {
    fontSize: 15,
    color: MUTED,
  },
  dropdownSelected: {
    fontSize: 15,
    color: TEXT,
  },
  detailsCard: {
    backgroundColor: CARD,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
  },
  detailsLeft: {
    flex: 1,
  },
  invoiceNo: {
    fontSize: 13,
    color: MUTED,
    marginBottom: 6,
  },
  invoiceDate: {
    fontSize: 22,
    fontWeight: '800',
    color: TEXT,
    marginBottom: 4,
  },
  dueOn: {
    fontSize: 13,
    color: MUTED,
  },
  detailsRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    maxWidth: '42%',
  },
  signatureLabel: {
    fontSize: 13,
    color: MUTED,
    marginBottom: 6,
  },
  signatureValue: {
    fontSize: 20,
    fontWeight: '600',
    fontStyle: 'italic',
    color: TEXT,
    textAlign: 'right',
  },
  itemsCard: {
    backgroundColor: CARD,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 16,
  },
  emptyItems: {
    fontSize: 14,
    color: MUTED,
    lineHeight: 20,
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D9DDE3',
  },
  itemRowLast: {
    borderBottomWidth: 0,
  },
  itemThumb: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: SURFACE,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginRight: 12,
  },
  itemThumbImage: {
    width: '100%',
    height: '100%',
  },
  itemBody: {
    flex: 1,
    marginRight: 8,
  },
  itemTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: TEXT,
    marginBottom: 3,
  },
  itemMeta: {
    fontSize: 13,
    color: MUTED,
  },
  itemAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: TEXT,
    marginRight: 4,
  },
  itemRemove: {
    padding: 4,
  },
  addItemBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: BRAND,
    borderRadius: 7,
    paddingVertical: 10,
    paddingHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
  },
  addItemBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  totalsBlock: {
    marginTop: 8,
    paddingTop: 8,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 18,
    paddingVertical: 4,
  },
  totalRowLast: {
    marginTop: 2,
  },
  totalLabel: {
    fontSize: 14,
    color: MUTED,
    minWidth: 88,
    textAlign: 'right',
  },
  totalValue: {
    fontSize: 14,
    color: MUTED,
    minWidth: 96,
    textAlign: 'right',
  },
  totalLabelStrong: {
    fontSize: 16,
    fontWeight: '800',
    color: TEXT,
    minWidth: 88,
    textAlign: 'right',
  },
  totalValueStrong: {
    fontSize: 16,
    fontWeight: '800',
    color: TEXT,
    minWidth: 96,
    textAlign: 'right',
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 8,
    backgroundColor: BG,
  },
  sendBtn: {
    backgroundColor: BRAND,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  sendBtnDisabled: {
    opacity: 0.7,
  },
  sendBtnText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  modalSheetWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: SURFACE,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: TEXT,
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: MUTED,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    fontSize: 16,
    color: TEXT,
    backgroundColor: '#FAFAFA',
    marginBottom: 12,
  },
  fieldRow: {
    flexDirection: 'row',
    gap: 12,
  },
  fieldHalf: {
    flex: 1,
  },
  modalSaveBtn: {
    backgroundColor: BRAND,
    borderRadius: 7,
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 4,
  },
  modalSaveBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
