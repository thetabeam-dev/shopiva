import { useNavigation, useRoute } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Dropdown } from 'react-native-element-dropdown';
import { TextInput } from 'react-native-gesture-handler';
import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  types,
} from '@react-native-documents/picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getStoredUser } from '../auth/session';
import { connectChatSocket, emitSocketAck } from '../socket/chatSocket';
import { set_orderInfo } from '../../redux/order';
import { useDispatch, useSelector } from 'react-redux';
import { fetchShopDetails, fetchShopOwner, uploadDeliveryEvidence } from '../api';
import { getStorefrontShopDelivery } from '../api/storefront';
import { formatNaira } from '../utils/formatNaira';
import { computeMultiItemShippingFee, normalizeShopDelivery } from '../utils/vendorDelivery';
import { formatShippingAddress, shippingAddressState } from '../utils/shippingAddress';
import { isOrderPickupFulfillment } from '../utils/orderFulfillment';
import FormKeyboardAvoiding from '../components/FormKeyboardAvoiding';
import Icon from 'react-native-vector-icons/Ionicons';
import { deliveryTimeKey } from '../utils/deliveryTime';

const VendorRejectReason = [
  { label: 'out of stock', value: 'out_of_stock' },
  { label: 'incorrect price', value: 'incorrect_price' },
  { label: 'cannot deliver', value: 'cannot_deliver' },
  { label: 'product damaged', value: 'product_damaged' },
  { label: 'store unavailable', value: 'store_unavailable' },
  { label: 'suspected fraud', value: 'suspected_fraud' },
  { label: 'shipping delay', value: 'shipping_delay' },
  { label: 'duplicate order', value: 'duplicate_order' },
  { label: 'product discontinued', value: 'product_discontinued' },
  { label: 'Shipping fee not enough', value: 'incompatible_shipping_fee' },
];

/** Used when vendor commits to a delivery / ship-by window. */
const FULFILLMENT_TIMEFRAME_OPTIONS = [
  { label: 'Within 24 hours (today)', value: '24_hrs' },
  { label: 'Within 48 hours (tomorrow)', value: '48_hrs' },
  { label: 'Within 72 hours (3 days)', value: '72_hrs' },
  { label: 'Within 96 hours (4 days)', value: '96_hrs' },
  { label: 'Within 120 hours (5 days)', value: '120_hrs' },
  { label: 'Within 144 hours (6 days)', value: '144_hrs' },
  { label: 'Within 168 hours (7 days)', value: '168_hrs' },
];

const SHIPPING_METHOD_OPTIONS = [
  { label: 'Third-party logistics partner', value: 'third_party_logistics' },
  { label: 'Dispatch rider', value: 'dispatch_rider' },
  { label: 'Courier service', value: 'courier_service' },
  { label: 'Bus transport / waybill', value: 'bus_waybill' },
  { label: 'Self delivery', value: 'self_delivery' },
  { label: 'Customer pickup', value: 'customer_pickup' },
];

/** Carrier-assisted methods need a tracking / reference ID; self delivery / customer pickup do not. */
function shippingUsesTrackingId(method) {
  const key = String(method ?? '').trim();
  return key !== '' && key !== 'self_delivery' && key !== 'customer_pickup';
}

function orderIsPickup(data) {
  return isOrderPickupFulfillment({
    shippingAddress: data?.shipping_address,
    shippingMethod: data?.shipping_method,
    shippingFee: data?.shipping_fee,
    orderEvents: data?.order_events,
    fulfillment: data?.fulfillment,
    isPickup: data?.is_pickup,
  });
}

function phoneDigits(raw) {
  return String(raw ?? '').replace(/\D/g, '');
}

function isValidTrackingPhone(raw) {
  const digits = phoneDigits(raw);
  return digits.length === 11 && digits.startsWith('0');
}

function phonesMatch(a, b) {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (da.length < 10 || db.length < 10) return false;
  return da.slice(-10) === db.slice(-10);
}

/** Who handles the final mile when marking out for delivery. */
const FINAL_DELIVERY_HANDLER_OPTIONS = [
  { label: 'Third-party logistics', value: 'third_party_logistics' },
  { label: 'Dispatch rider', value: 'dispatch_rider' },
  { label: 'Courier service', value: 'courier_service' },
  { label: 'Bus transport / waybill', value: 'bus_waybill' },
  { label: 'My team / Me', value: 'vendor_team' },
  { label: 'Customer pickup (at hub)', value: 'customer_pickup_hub' },
];

function mapShippingMethodToFinalHandler(method) {
  const key = String(method ?? '').trim();
  if (!key) return null;
  if (key === 'self_delivery') return 'vendor_team';
  if (FINAL_DELIVERY_HANDLER_OPTIONS.some(o => o.value === key)) return key;
  return null;
}

const MAX_DELIVERY_EVIDENCE = 8;

const CANCEL_ORDER_REASONS = [
  { label: 'Changed my mind / Ordered by mistake', value: 'changed_mind' },
  { label: 'Shipping is taking too long', value: 'delayed_shipping' },
  { label: 'Vendor asked me to cancel', value: 'vendor_requested_cancel' },
  { label: 'Found a better price elsewhere', value: 'better_price' },
  { label: 'Other', value: 'other' },
];

export default function OrderActionScreen() {
  const { action, data } = useRoute().params;
  const [acceptance_value, set_acceptance_value] = useState('');

  function updateAccptance(data) {
    set_acceptance_value(data.value);
  }

  return (
    <>
      {action === 'acceptance' && (
        <Acceptance
          acceptance_value={acceptance_value}
          data={data}
          updateAccptance={updateAccptance}
        />
      )}

      {action === 'processing' && <Processing data={data} />}

      {action === 'shipping' && <Shipping data={data} />}

      {action === 'out_for_delivery' && <OutForDelivery data={data} />}

      {action === 'delivered' && <MarkAsDelivered data={data} />}

      {action === 'confirmation' && <ConfirmDelivery data={data} />}
      {action === 'cancellation' && data?.actor_type === 'vendor' && (
        <VendorCancelOrder data={data} />
      )}
      {action === 'cancellation' && data?.actor_type === 'customer' && (
        <CancelOrder data={data} />
      )}
    </>
  );
}

function ConfirmCheckbox({ checked, onToggle, label, rowStyle }) {
  return (
    <Pressable
      onPress={() => onToggle(!checked)}
      style={({ pressed }) => [
        styles.checkboxRow,
        rowStyle,
        pressed && styles.checkboxRowPressed,
      ]}
    >
      <View style={[styles.checkboxBox, checked && styles.checkboxBoxChecked]}>
        {checked ? <Text style={styles.checkboxMark}>✓</Text> : null}
      </View>
      <Text style={styles.checkboxLabel}>{label}</Text>
    </Pressable>
  );
}

function formatShippingFeeInput(raw) {
  const cleaned = String(raw ?? '').replace(/[^\d.]/g, '');
  if (!cleaned) return '';
  const dot = cleaned.indexOf('.');
  const whole = (dot === -1 ? cleaned : cleaned.slice(0, dot)).replace(/^0+(?=\d)/, '');
  const fraction = dot === -1 ? '' : cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  const grouped = (whole || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (dot === -1) return grouped === '0' && cleaned !== '0' ? '' : grouped;
  return `${grouped}.${fraction}`;
}

function shippingFeeNumber(value) {
  const amount = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(amount) ? amount : NaN;
}

function Acceptance({ acceptance_value, updateAccptance, data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(false);
  const isPickup = orderIsPickup(data);

  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  const [confirmItemsInStock, setConfirmItemsInStock] = useState(false);
  const [confirmFulfillOnTime, setConfirmFulfillOnTime] = useState(false);
  const [confirmPerformancePolicy, setConfirmPerformancePolicy] =
    useState(false);
  const [shippingFee, setShippingFee] = useState('');
  const fixedShippingFee = isPickup
    ? 0
    : Number(data?.shipping_fee) > 0
      ? Number(data.shipping_fee)
      : null;
  const [shopShippingCap, setShopShippingCap] = useState(null);

  const navigation = useNavigation();
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const shopId = data?.shop_id;
      const itemCount = Math.max(1, Math.round(Number(data?.item_count) || 1));
      const stateName = shippingAddressState(data?.shipping_address).trim().toLowerCase();
      if (!shopId || !stateName) return;
      try {
        const raw = await getStorefrontShopDelivery(shopId);
        const delivery = normalizeShopDelivery(raw);
        const loc = delivery?.locations?.find((row) => {
          const name = String(row?.name ?? '').trim().toLowerCase();
          return name === stateName || name.replace(/\s+state$/, '') === stateName;
        });
        if (!loc || cancelled) return;
        const cap = computeMultiItemShippingFee(itemCount, loc.fee, loc.discountPercent);
        if (!cancelled) setShopShippingCap(cap);
      } catch {
        if (!cancelled) setShopShippingCap(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data?.shop_id, data?.item_count, data?.shipping_address]);
  useEffect(() => {
    connectChatSocket();
  }, []);

  if (data.stage === 'order_rejected') {
    return (
      <>
        {(
          <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
            {loading && <Spinner />}
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.processingScrollContent,
                styles.acceptanceScrollPaddingBottom,
                { paddingTop: 15 },
              ]}
            >
              <View style={styles.processingCard}>
                <Text style={styles.processingSectionTitle}>
                  Cannot fulfill this order
                </Text>
                <Text style={styles.processingSectionSubtitle}>
                  Choose the reason that best matches the situation. This is
                  shared with the customer.
                </Text>
                <Dropdown
                  style={styles.processingDropdown}
                  containerStyle={styles.dropdownContainer}
                  placeholderStyle={styles.placeholderStyle}
                  selectedTextStyle={styles.selectedTextStyle}
                  itemTextStyle={styles.itemTextStyle}
                  inputSearchStyle={styles.inputSearchStyle}
                  iconStyle={styles.iconStyle}
                  data={VendorRejectReason}
                  search
                  maxHeight={280}
                  labelField="label"
                  valueField="value"
                  placeholder="Select reason"
                  searchPlaceholder="Search reasons..."
                  value={acceptance_value}
                  onChange={item => {
                    updateAccptance(item);
                    setReason(item.value);
                  }}
                />
              </View>
              {acceptance_value === 'other' && (
                <View style={styles.processingCard}>
                  <Text style={styles.processingFieldLabel}>Other reason</Text>
                  <Text style={styles.processingFieldHint}>
                    Briefly explain so the customer understands.
                  </Text>
                  <TextInput
                    style={[styles.textInput, styles.acceptanceFormInput]}
                    placeholder="Describe the reason"
                    onChangeText={txt => setReason(txt)}
                  />
                </View>
              )}
              <View style={styles.processingCard}>
                <Text style={styles.processingFieldLabel}>
                  Additional details (optional)
                </Text>
                <Text style={styles.processingFieldHint}>
                  Extra context for support or your own records.
                </Text>
                <TextInput
                  style={[
                    styles.textInput,
                    styles.textInputMultiline,
                    styles.acceptanceFormInput,
                  ]}
                  multiline
                  placeholder="Add optional notes…"
                  onChangeText={txt => setNote(txt)}
                />
              </View>
            </ScrollView>

            <View
              style={[
                styles.actionBar,
                { paddingBottom: Math.max(insets.bottom, 12) },
              ]}
            >
              <Pressable
                onPress={e => navigation.goBack()}
                style={({ pressed }) => [
                  styles.btnSecondary,
                  pressed && styles.btnSecondaryPressed,
                ]}
              >
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </Pressable>

              <Pressable
                // onPress={onResendInvoice}
                onPress={e => {
                  Alert.alert(
                    'Reject Order Warning',
                    'You will not be able to reinstate this order after you reject it.',
                    [
                      {
                        text: 'Cancel',
                        style: 'cancel',
                      },
                      {
                        text: 'Reject',
                        style: 'destructive',
                        onPress: async () => {
                          setLoading(!loading);
                          const u = await getStoredUser();
                          const response = await emitSocketAck(
                            'order_acceptance',
                            {
                              ...data,
                              meta: {
                                reason: reason,
                              },
                              notes: note,
                              actor_id: u.id,
                            },
                          );
                          if (response.success) {
                            dispatch(set_orderInfo(response.result));
                            navigation.goBack();
                          }
                        },
                      },
                    ],
                  );
                }}
                style={({ pressed }) => [
                  styles.btnReject,
                  pressed && styles.btnRejectPressed,
                ]}
              >
                <Text style={styles.btnRejectText}>Reject</Text>
              </Pressable>
            </View>
          </FormKeyboardAvoiding>
        )}
      </>
    );
  } else {
    return (
      <>
        {(
          <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
            {loading && <Spinner />}
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.processingScrollContent,
                styles.acceptanceScrollPaddingBottom,
                { paddingTop: 15 },
              ]}
            >
              <View style={styles.processingCard}>
                <Text style={styles.processingSectionTitle}>
                  {isPickup ? 'Pickup location' : 'Delivery destination'}
                </Text>
                <Text style={styles.processingSectionSubtitle}>
                  {formatShippingAddress(data?.shipping_address)}
                </Text>
                <Text style={styles.processingFieldHint}>
                  {isPickup
                    ? 'Buyer will collect this order from your shop'
                    : "Buyer's full delivery address and landmark"}
                </Text>
              </View>

              {isPickup || fixedShippingFee != null ? null : (
              <View style={styles.processingCard}>
                <Text style={styles.processingSectionTitle}>Set shipping fee</Text>
                <Text style={styles.processingFieldHint}>
                  Enter the shipping fee for this delivery address.
                  {shopShippingCap == null ? '' : ` It cannot be more than ${formatNaira(shopShippingCap)}, the fee set on your shop.`}
                </Text>
                <TextInput
                  style={[styles.textInput, styles.acceptanceFormInput]}
                  placeholder="Shipping fee"
                  keyboardType="decimal-pad"
                  value={shippingFee}
                  onChangeText={(txt) => setShippingFee(formatShippingFeeInput(txt))}
                />
              </View>
              )}

              <View style={styles.processingCard}>
                <Text style={styles.processingSectionSubtitle}>
                  Confirm each statement. The customer is notified as soon as
                  you accept.
                </Text>
                <View style={styles.processingChecklist}>
                  <ConfirmCheckbox
                    checked={confirmItemsInStock}
                    onToggle={setConfirmItemsInStock}
                    label="Items are available in stock"
                    rowStyle={styles.processingCheckboxRow}
                  />
                  <View style={styles.processingChecklistDivider} />
                  <ConfirmCheckbox
                    checked={confirmFulfillOnTime}
                    onToggle={setConfirmFulfillOnTime}
                    label="I can fulfill this order on time"
                    rowStyle={styles.processingCheckboxRow}
                  />
                  <View style={styles.processingChecklistDivider} />
                  <ConfirmCheckbox
                    checked={confirmPerformancePolicy}
                    onToggle={setConfirmPerformancePolicy}
                    label="I understand performance policy"
                    rowStyle={styles.processingCheckboxRow}
                  />
                </View>
              </View>

              <View style={styles.processingCard}>
                <Text style={styles.processingFieldLabel}>
                  Notes (optional)
                </Text>
                <Text style={styles.processingFieldHint}>
                  Optional message stored on the order.
                </Text>
                <TextInput
                  style={[
                    styles.textInput,
                    styles.textInputMultiline,
                    styles.acceptanceFormInput,
                  ]}
                  multiline
                  placeholder="Note something down…"
                  onChangeText={txt => setNote(txt)}
                />
              </View>

              <View
                style={[styles.processingCard, styles.acceptDisclaimerCard]}
              >
                <Text style={styles.acceptIntroText}>
                  By accepting this order, you confirm that the products are
                  available and will be shipped within the required timeframe.
                </Text>
              </View>
            </ScrollView>

            <View
              style={[
                styles.actionBar,
                { paddingBottom: Math.max(insets.bottom, 12) },
              ]}
            >
              <Pressable
                onPress={e => navigation.goBack()}
                style={({ pressed }) => [
                  styles.btnSecondary,
                  pressed && styles.btnSecondaryPressed,
                ]}
              >
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </Pressable>

              <Pressable
                onPress={async () => {
                  if (
                    !confirmItemsInStock ||
                    !confirmFulfillOnTime ||
                    !confirmPerformancePolicy
                  ) {
                    Alert.alert(
                      'Confirmation required',
                      'Please confirm all statements before accepting this order.',
                    );
                    return;
                  }
                  const shippingFeeAmount = isPickup
                    ? 0
                    : (fixedShippingFee ?? shippingFeeNumber(shippingFee));
                  if (
                    !isPickup &&
                    fixedShippingFee == null &&
                    (!Number.isFinite(shippingFeeAmount) || shippingFeeAmount < 0 || shippingFee.trim() === '')
                  ) {
                    Alert.alert(
                      'Shipping fee required',
                      'Enter the shipping fee for this delivery address.',
                    );
                    return;
                  }
                  if (
                    !isPickup &&
                    fixedShippingFee == null &&
                    shopShippingCap != null &&
                    shippingFeeAmount > shopShippingCap
                  ) {
                    Alert.alert(
                      'Shipping fee',
                      `This fee cannot be more than ${formatNaira(shopShippingCap)}, the shipping fee set on your shop for this State.`,
                    );
                    return;
                  }
                  setLoading(!loading);
                  const u = await getStoredUser();


                  async function AcceptSubmit() {
                    const response = await emitSocketAck('order_acceptance', {
                      ...data,
                      meta: {
                        ...(data.meta && typeof data.meta === 'object'
                          ? data.meta
                          : {}),
                        vendor_confirmations: {
                          items_in_stock: true,
                          fulfill_on_time: true,
                          performance_policy: true,
                        },
                        shipping_fee: shippingFeeAmount,
                        estimated_shipping_fee: Number(data?.shipping_fee) || null,
                        fulfillment: isPickup ? 'pickup' : 'delivery',
                      },
                      notes: note,
                      actor_id: u.id,
                    });
                    if (response.success) {
                      dispatch(set_orderInfo(response.result));
                      navigation.goBack();
                    }
                  }
                  Alert.alert(
                    'Confirm order acceptance',
                    isPickup
                      ? 'By accepting this order, you agree to prepare it for customer pickup at your shop'
                      : 'By accepting this order, you agree to deliver the item to the customer',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Confirm',
                        style: 'default',
                        onPress: AcceptSubmit,
                      },
                    ],
                  );
                }}
                style={({ pressed }) => [
                  styles.btnAccept,
                  pressed && styles.btnAcceptPressed,
                ]}
              >
                <Text style={styles.btnAcceptText}>Accept</Text>
              </Pressable>
            </View>
          </FormKeyboardAvoiding>
        )}
      </>
    );
  }
}

function Processing({ data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const navigation = useNavigation();

  const [loading, setLoading] = useState(false);
  const [startedProcessing, setStartedProcessing] = useState(false);
  const [shipWithinCommitment, setShipWithinCommitment] = useState(false);

  useEffect(() => {
    connectChatSocket();
  }, []);

  const submitProcessingMeta = () => ({
    ...(data.meta && typeof data.meta === 'object' ? data.meta : {}),
    started_processing: startedProcessing,
    ship_within_commitment: shipWithinCommitment,
  });

  const validateProcessing = () => {
    if (!startedProcessing || !shipWithinCommitment) {
      Alert.alert(
        'Confirmations required',
        'Check both boxes to confirm you are processing this order on schedule.',
      );
      return false;
    }
    return true;
  };

  const runProcessingConfirm = async () => {
    if (!validateProcessing()) return;
    setLoading(!loading);
    const u = await getStoredUser();
    const response = await emitSocketAck('order_processing', {
      ...data,
      meta: submitProcessingMeta(),
      outcome: 'success',
      actor_id: u.id,
    });
    if (response.success) {
      dispatch(set_orderInfo(response.result));
      navigation.goBack();
    }
  };

  return (
    <>
      {(
        <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
          {loading && <Spinner />}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.processingScrollContent,
              styles.acceptanceScrollPaddingBottom,
              { paddingTop: 15 },
            ]}
          >
            <View style={styles.processingCard}>
              <Text style={styles.processingSectionTitle}>Process order</Text>
              <Text style={styles.processingSectionSubtitle}>
                Confirm you are actively preparing this order and will ship on
                time.
              </Text>
              <View style={styles.processingChecklist}>
                <ConfirmCheckbox
                  checked={startedProcessing}
                  onToggle={setStartedProcessing}
                  label="I've started processing this order"
                  rowStyle={styles.processingCheckboxRow}
                />
                <View style={styles.processingChecklistDivider} />
                <ConfirmCheckbox
                  checked={shipWithinCommitment}
                  onToggle={setShipWithinCommitment}
                  label="Order will ship within the required timeframe"
                  rowStyle={styles.processingCheckboxRow}
                />
              </View>
            </View>

            <View style={[styles.processingCard, styles.acceptDisclaimerCard]}>
              <Text style={styles.acceptIntroText}>
                By confirming, you state that the order is being prepared for
                shipment according to your commitments.
              </Text>
            </View>
          </ScrollView>
          <View
            style={[
              styles.actionBar,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnSecondaryPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>Cancel</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Alert.alert(
                  'Confirm processing',
                  'Confirm you have started preparing this order for shipment.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Confirm',
                      style: 'default',
                      onPress: runProcessingConfirm,
                    },
                  ],
                );
              }}
              style={({ pressed }) => [
                styles.btnAccept,
                pressed && styles.btnAcceptPressed,
              ]}
            >
              <Text style={styles.btnAcceptText}>Confirm</Text>
            </Pressable>
          </View>
        </FormKeyboardAvoiding>
      )}
    </>
  );
}

function Shipping({ data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const navigation = useNavigation();
  const isPickup = orderIsPickup(data);
  const [loading, setLoading] = useState(false);
  const [handedOffForShipping, setHandedOffForShipping] = useState(false);
  const [withinCommittedTimeframe, setWithinCommittedTimeframe] =
    useState(false);
  const [shippingMethod, setShippingMethod] = useState(
    isPickup ? 'customer_pickup' : null,
  );
  const [estimatedDelivery, setEstimatedDelivery] = useState(() => deliveryTimeKey(data?.invoice_delivery_time));
  const [logisticProvider, setLogisticProvider] = useState('');
  const [trackingId, setTrackingId] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [shopContactPhone, setShopContactPhone] = useState('');

  useEffect(() => {
    connectChatSocket();
  }, []);

  useEffect(() => {
    if (isPickup) setShippingMethod('customer_pickup');
  }, [isPickup]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const u = await getStoredUser();
      if (!cancelled) setVendorPhone(String(u?.phone ?? u?.phone_number ?? '').trim());
      const shopId = data?.shop_id;
      const userId = u?.id;
      if (!shopId || !userId) return;
      try {
        const shop = await fetchShopDetails(shopId, userId);
        if (cancelled) return;
        setShopContactPhone(
          String(shop.contactphone ?? shop.contactPhone ?? '').trim(),
        );
      } catch {
        /* vendor/shop phones still used from the signed-in profile when shop fetch fails */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data?.shop_id]);

  const optionLabel = (options, value) =>
    options.find(o => o.value === value)?.label ?? null;

  const effectiveShippingMethod = isPickup ? 'customer_pickup' : shippingMethod;

  const buildShippingMeta = () => ({
    ...(data.meta && typeof data.meta === 'object' ? data.meta : {}),
    handed_off_for_shipping: handedOffForShipping,
    within_committed_timeframe: withinCommittedTimeframe,
    shipping_method: effectiveShippingMethod,
    shipping_method_label: optionLabel(SHIPPING_METHOD_OPTIONS, effectiveShippingMethod),
    estimated_delivery: estimatedDelivery,
    estimated_delivery_label: optionLabel(
      FULFILLMENT_TIMEFRAME_OPTIONS,
      estimatedDelivery,
    ),
    logistic_provider: shippingUsesTrackingId(effectiveShippingMethod)
      ? logisticProvider.trim() || null
      : null,
    tracking_id: shippingUsesTrackingId(effectiveShippingMethod)
      ? trackingId.trim() || null
      : null,
    fulfillment: isPickup ? 'pickup' : 'delivery',
  });

  const validateShipping = () => {
    if (!handedOffForShipping || !withinCommittedTimeframe) {
      Alert.alert(
        'Confirmations required',
        isPickup
          ? 'Confirm both statements before you mark this order ready for pickup.'
          : 'Confirm both statements before you mark this order as shipping.',
      );
      return false;
    }
    if (!isPickup && (shippingMethod == null || shippingMethod === '')) {
      Alert.alert(
        'Shipping method',
        'Select how this order is being sent to the customer.',
      );
      return false;
    }
    if (!isPickup && shippingUsesTrackingId(shippingMethod)) {
      if (!logisticProvider.trim()) {
        Alert.alert(
          'Logistics provider required',
          'Enter the company or service handling this shipment. Self delivery is the only option that skips this.',
        );
        return false;
      }
      const tid = trackingId.trim();
      if (!isValidTrackingPhone(tid)) {
        Alert.alert(
          'Logistics phone required',
          'Enter an 11-digit phone number starting with 0.',
        );
        return false;
      }
      if (phonesMatch(tid, vendorPhone) || phonesMatch(tid, shopContactPhone)) {
        Alert.alert(
          'Use a logistics number',
          'This cannot be your own phone number or your shop contact number. Enter the logistics provider’s number.',
        );
        return false;
      }
    }
    if (estimatedDelivery == null || estimatedDelivery === '') {
      Alert.alert(
        isPickup ? 'Pickup window' : 'Delivery window',
        isPickup
          ? 'Select when the customer should expect the order to be ready for pickup.'
          : 'Select when the customer should expect delivery (or pickup).',
      );
      return false;
    }
    return true;
  };

  const submitShipping = async () => {
    if (!validateShipping()) return;
    setLoading(true);
    try {
      const u = await getStoredUser();
      // Pickup skips shipping stage on the API (processing → out_for_delivery).
      const response = await emitSocketAck('order_shipping', {
        order_id: data.order_id,
        recipient: data.recipient,
        actor_type: data.actor_type || 'vendor',
        event_type: isPickup ? 'delivery' : 'shipping',
        stage: isPickup ? 'order_out_for_delivery' : 'order_shipping',
        meta: buildShippingMeta(),
        notes: data.notes || '',
        outcome: 'success',
        actor_id: u.id,
        app_role: 'vendor',
      });
      if (response.success) {
        dispatch(set_orderInfo(response.result));
        navigation.goBack();
      } else {
        Alert.alert(
          isPickup ? 'Could not mark ready for pickup' : 'Could not mark as shipping',
          response?.message || response?.error || 'Try again.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>


      {(
        <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
          {loading && <Spinner />}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.processingScrollContent,
              styles.acceptanceScrollPaddingBottom,
              { paddingTop: 15 },
            ]}
          >
            {/* 1 — Commitments */}
            <View style={styles.processingCard}>
              <Text style={styles.processingSectionTitle}>
                {isPickup ? 'Ready for pickup' : 'Ship order'}
              </Text>
              <Text style={styles.processingSectionSubtitle}>
                {isPickup
                  ? 'Confirm the order is ready at your shop and still matches what you promised.'
                  : 'Confirm the order is on its way and still matches what you promised.'}
              </Text>
              <View style={styles.processingChecklist}>
                <ConfirmCheckbox
                  checked={handedOffForShipping}
                  onToggle={setHandedOffForShipping}
                  label={
                    isPickup
                      ? 'This order is ready for the customer to pick up at my shop'
                      : "I've shipped this order or released it for shipping"
                  }
                  rowStyle={styles.processingCheckboxRow}
                />
                <View style={styles.processingChecklistDivider} />
                <ConfirmCheckbox
                  checked={withinCommittedTimeframe}
                  onToggle={setWithinCommittedTimeframe}
                  label={
                    isPickup
                      ? 'Ready time stays within the timeframe I committed to'
                      : 'Shipping stays within the timeframe I committed to'
                  }
                  rowStyle={styles.processingCheckboxRow}
                />

              </View>
            </View>

            {/* 2 — How it ships (delivery only) */}
            {isPickup ? null : (
            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>Shipping method</Text>
              <Text style={styles.processingFieldHint}>
                How is this order reaching the customer?
              </Text>
              <Dropdown
                style={styles.processingDropdown}
                containerStyle={styles.dropdownContainer}
                placeholderStyle={styles.placeholderStyle}
                selectedTextStyle={styles.selectedTextStyle}
                itemTextStyle={styles.processingDropdownItem}
                iconStyle={styles.iconStyle}
                data={SHIPPING_METHOD_OPTIONS.filter((o) => o.value !== 'customer_pickup')}
                maxHeight={320}
                labelField="label"
                valueField="value"
                placeholder="Select shipping method"
                value={shippingMethod}
                onChange={item => {
                  setShippingMethod(item.value);
                  if (!shippingUsesTrackingId(item.value)) {
                    setLogisticProvider('');
                    setTrackingId('');
                  }
                }}
              />
              {shippingUsesTrackingId(shippingMethod) ? (
                <>
                  <Text
                    style={[
                      styles.processingFieldLabel,
                      styles.shippingTrackingLabel,
                    ]}
                  >
                    Logistics provider
                  </Text>
                  <Text style={styles.processingFieldHint}>
                    Company or service moving this order — courier, dispatch
                    company, or bus line. Not required for self delivery.
                  </Text>
                  <TextInput
                    style={[styles.textInput, styles.acceptanceFormInput]}
                    placeholder="Enter logistics provider"
                    value={logisticProvider}
                    onChangeText={setLogisticProvider}
                    autoCapitalize="words"
                    autoCorrect={false}
                  />
                  <Text
                    style={[
                      styles.processingFieldLabel,
                      styles.shippingTrackingLabel,
                    ]}
                  >
                    {`Courier contact / logistics contact (${optionLabel(SHIPPING_METHOD_OPTIONS, shippingMethod) || 'shipping method'} phone number)`}
                  </Text>
                  <Text style={styles.processingFieldHint}>
                    11-digit phone number starting with 0. Do not use your personal number or your shop contact number.
                  </Text>
                  <TextInput
                    style={[styles.textInput, styles.acceptanceFormInput]}
                    placeholder="08012345678"
                    value={trackingId}
                    onChangeText={(text) =>
                      setTrackingId(phoneDigits(text).slice(0, 11))
                    }
                    keyboardType="phone-pad"
                    maxLength={11}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </>
              ) : null}
            </View>
            )}

            {/* 3 — When it arrives */}
            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>
                {isPickup ? 'Expected ready window' : 'Expected delivery window'}
              </Text>
              <Text style={styles.processingFieldHint}>
                {isPickup
                  ? 'When should the customer expect the order to be ready at your shop?'
                  : 'When should the customer expect the order? Align this with the method you chose.'}
              </Text>
              <Dropdown
                style={styles.processingDropdown}
                containerStyle={styles.dropdownContainer}
                placeholderStyle={styles.placeholderStyle}
                selectedTextStyle={styles.selectedTextStyle}
                itemTextStyle={styles.processingDropdownItem}
                iconStyle={styles.iconStyle}
                data={FULFILLMENT_TIMEFRAME_OPTIONS}
                maxHeight={360}
                labelField="label"
                valueField="value"
                placeholder="Select timeframe"
                value={estimatedDelivery}
                onChange={item => setEstimatedDelivery(item.value)}
              />
            </View>

            {/* 4 — Disclaimer */}
            <View style={[styles.processingCard, styles.acceptDisclaimerCard]}>
              <Text style={styles.acceptIntroText}>
                {isPickup
                  ? 'By confirming, you state that this order is ready for pickup at your shop. Keep the customer updated if anything changes.'
                  : 'By confirming, you state that shipment details above are accurate. Keep the customer updated if anything changes.'}
              </Text>
              {!isPickup && shippingUsesTrackingId(shippingMethod) ? (
                <View style={styles.shippingNotice}>
                  <Icon name="information-circle" size={20} color="#B45309" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.shippingNoticeTitle}>Notice</Text>
                    <Text style={styles.shippingNoticeText}>
                      Please provide your phone number to the logistics provider. You’ll receive a call when your item arrives at the pickup location, so you can update your order status to Ready for Pickup.
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          </ScrollView>
          <View
            style={[
              styles.actionBar,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnSecondaryPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>Cancel</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Alert.alert(
                  isPickup ? 'Confirm ready for pickup' : 'Confirm shipping',
                  isPickup
                    ? 'Tell the customer this order is ready to collect at your shop?'
                    : 'Submit this shipping update for the customer?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Confirm',
                      style: 'default',
                      onPress: submitShipping,
                    },
                  ],
                );
              }}
              style={({ pressed }) => [
                styles.btnAccept,
                pressed && styles.btnAcceptPressed,
              ]}
            >
              <Text style={styles.btnAcceptText}>Confirm</Text>
            </Pressable>
          </View>
        </FormKeyboardAvoiding>
      )}
    </>
  );
}

function OutForDelivery({ data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const navigation = useNavigation();
  const { orderInfo } = useSelector(s => s.orderInfo);
  const isPickup = orderIsPickup({
    ...data,
    shipping_address:
      data?.shipping_address ?? orderInfo?.order?.shipping_address,
  });
  const shippingMethod = String(
    data?.shipping_method ?? orderInfo?.order?.shipping_method ?? '',
  );
  const shippingTrackingPhone = phoneDigits(
    data?.tracking_number ?? orderInfo?.order?.tracking_number ?? '',
  ).slice(0, 11);
  const [loading, setLoading] = useState(false);
  const [confirmOutForDelivery, setConfirmOutForDelivery] = useState(false);
  const [finalDeliveryHandler, setFinalDeliveryHandler] = useState(() =>
    isPickup ? 'customer_pickup_hub' : mapShippingMethodToFinalHandler(shippingMethod),
  );
  const [riderContact, setRiderContact] = useState('');
  const [pickupStationAddress, setPickupStationAddress] = useState('');
  const requiresPickupStation = !isPickup && shippingUsesTrackingId(shippingMethod);

  useEffect(() => {
    connectChatSocket();
  }, []);

  useEffect(() => {
    if (isPickup) {
      setFinalDeliveryHandler('customer_pickup_hub');
      return;
    }
    const mapped = mapShippingMethodToFinalHandler(shippingMethod);
    if (mapped) setFinalDeliveryHandler(prev => prev ?? mapped);
  }, [shippingMethod, isPickup]);

  useEffect(() => {
    if (isPickup) return;
    if (!shippingUsesTrackingId(shippingMethod) || !isValidTrackingPhone(shippingTrackingPhone)) {
      return;
    }
    setRiderContact(prev => (prev.trim() ? prev : shippingTrackingPhone));
  }, [shippingMethod, shippingTrackingPhone, isPickup]);

  const optionLabel = (options, value) =>
    options.find(o => o.value === value)?.label ?? null;

  const buildMeta = () => ({
    ...(data.meta && typeof data.meta === 'object' ? data.meta : {}),
    out_for_delivery_confirmed: confirmOutForDelivery,
    final_delivery_handler: isPickup ? 'customer_pickup_hub' : finalDeliveryHandler,
    final_delivery_handler_label: optionLabel(
      FINAL_DELIVERY_HANDLER_OPTIONS,
      isPickup ? 'customer_pickup_hub' : finalDeliveryHandler,
    ),
    rider_contact: isPickup ? null : (riderContact.trim() || null),
    pickup_station_address: requiresPickupStation
      ? pickupStationAddress.trim() || null
      : null,
    fulfillment: isPickup ? 'pickup' : 'delivery',
  });

  const validate = () => {
    if (!confirmOutForDelivery) {
      Alert.alert(
        'Confirmation required',
        isPickup
          ? 'Confirm that this order is available for the customer to pick up before continuing.'
          : 'Confirm that this order is out for final delivery before continuing.',
      );
      return false;
    }
    if (!isPickup && (finalDeliveryHandler == null || finalDeliveryHandler === '')) {
      Alert.alert(
        'Final delivery',
        'Select who is handling the final delivery.',
      );
      return false;
    }
    if (requiresPickupStation && pickupStationAddress.trim().length < 8) {
      Alert.alert(
        'Pickup station required',
        'Enter the pickup station address. This is required when shipping is not self delivery.',
      );
      return false;
    }
    if (requiresPickupStation && !isValidTrackingPhone(riderContact)) {
      Alert.alert(
        'Rider contact required',
        'Enter an 11-digit rider phone number starting with 0. This is required when shipping is not self delivery.',
      );
      return false;
    }
    return true;
  };

  const submit = async () => {
    if (!validate()) return;
    setLoading(!loading);
    const u = await getStoredUser();
    const response = await emitSocketAck('order_out_for_delivery', {
      ...data,
      meta: buildMeta(),
      outcome: 'success',
      actor_id: u.id,
    });
    if (response.success) {
      dispatch(set_orderInfo(response.result));
      navigation.goBack();
    } else {
      Alert.alert(
        'Could not update order',
        response?.message || response?.error || 'Try again.',
      );
    }
  };

  return (
    <>

      {(

        <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
          {loading && <Spinner />}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.processingScrollContent,
              styles.acceptanceScrollPaddingBottom,
              { paddingTop: 15 },
            ]}
          >
            <View style={styles.processingCard}>
              <Text style={styles.processingSectionTitle}>
                {isPickup ? 'Available for pickup' : 'Out for delivery'}
              </Text>
              <Text style={styles.processingSectionSubtitle}>
                {isPickup
                  ? 'Tell the customer they can collect this order from your shop.'
                  : 'Tell the customer the order is on the final leg to them.'}
              </Text>
              <View style={styles.processingChecklist}>
                <ConfirmCheckbox
                  checked={confirmOutForDelivery}
                  onToggle={setConfirmOutForDelivery}
                  label={
                    isPickup
                      ? 'I confirm this order is available for the customer to pick up at my shop.'
                      : 'I confirm this order is currently out for final delivery.'
                  }
                  rowStyle={styles.processingCheckboxRow}
                />
              </View>
            </View>

            {isPickup ? null : (
            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>
                Who is handling the final delivery?
              </Text>
              <Text style={styles.processingFieldHint}>
                Choose the party completing the last mile to the customer.
              </Text>
              <Dropdown
                style={styles.processingDropdown}
                containerStyle={styles.dropdownContainer}
                placeholderStyle={styles.placeholderStyle}
                selectedTextStyle={styles.selectedTextStyle}
                itemTextStyle={styles.processingDropdownItem}
                iconStyle={styles.iconStyle}
                data={FINAL_DELIVERY_HANDLER_OPTIONS}
                maxHeight={320}
                labelField="label"
                valueField="value"
                placeholder="Select handler"
                value={finalDeliveryHandler}
                onChange={item => setFinalDeliveryHandler(item.value)}
              />
            </View>
            )}

            {requiresPickupStation ? (
              <View style={styles.processingCard}>
                <Text style={styles.processingFieldLabel}>
                  Pickup station address
                </Text>
                <Text style={styles.processingFieldHint}>
                  Where the customer or rider should collect this order. Required for logistics shipping.
                </Text>
                <TextInput
                  style={[styles.textInput, styles.acceptanceFormInput, { minHeight: 88, textAlignVertical: 'top' }]}
                  placeholder="Street, landmark, city"
                  value={pickupStationAddress}
                  onChangeText={setPickupStationAddress}
                  multiline
                  autoCapitalize="words"
                />
              </View>
            ) : null}

            {isPickup ? null : (
            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>
                {requiresPickupStation
                  ? 'Rider contact number'
                  : 'Rider contact number (optional)'}
              </Text>
              <Text style={styles.processingFieldHint}>
                {requiresPickupStation
                  ? '11-digit phone number starting with 0. Required when shipping is not self delivery.'
                  : 'If a rider or driver is involved, share their phone number for coordination.'}
              </Text>
              <TextInput
                style={[styles.textInput, styles.acceptanceFormInput]}
                placeholder="08012345678"
                value={riderContact}
                onChangeText={(text) => setRiderContact(phoneDigits(text).slice(0, 11))}
                keyboardType="phone-pad"
                maxLength={11}
              />
            </View>
            )}

          </ScrollView>

          <View
            style={[
              styles.actionBar,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnSecondaryPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                Alert.alert(
                  isPickup ? 'Confirm available for pickup' : 'Confirm out for delivery',
                  isPickup
                    ? 'Tell the customer they can collect this order at your shop?'
                    : 'Submit this update for the customer?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Confirm',
                      style: 'default',
                      onPress: submit,
                    },
                  ],
                );
              }}
              style={({ pressed }) => [
                styles.btnAccept,
                pressed && styles.btnAcceptPressed,
              ]}
            >
              <Text style={styles.btnAcceptText}>Confirm</Text>
            </Pressable>
          </View>
        </FormKeyboardAvoiding>
      )}
    </>
  );
}

function MarkAsDelivered({ data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const navigation = useNavigation();
  const isPickup = orderIsPickup(data);
  const [confirmed, setConfirmed] = useState(false);
  /** @type {{ id: string; uri: string; name: string; type: string }[]} */
  const [evidence, setEvidence] = useState([]);
  const [evidenceUploading, setEvidenceUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    connectChatSocket();
  }, []);

  const addEvidence = async () => {
    if (evidenceUploading) return;
    if (evidence.length >= MAX_DELIVERY_EVIDENCE) {
      Alert.alert(
        'Limit reached',
        `You can add up to ${MAX_DELIVERY_EVIDENCE} photos.`,
      );
      return;
    }
    try {
      const picked = await pick({
        type: [types.images],
        allowMultiSelection: true,
      });
      const remaining = MAX_DELIVERY_EVIDENCE - evidence.length;
      const slice = picked.slice(0, remaining);
      if (slice.length === 0) return;

      const copies = await keepLocalCopy({
        files: slice.map(f => ({
          uri: f.uri,
          fileName: f.name || 'photo.jpg',
          ...(f.isVirtual && f.convertibleToMimeTypes?.[0]?.mimeType
            ? {
              convertVirtualFileToType: f.convertibleToMimeTypes[0].mimeType,
            }
            : {}),
        })),
        destination: 'cachesDirectory',
      });
      const uriBySource = Object.fromEntries(
        copies.map(c => [
          c.sourceUri,
          c.status === 'success' ? c.localUri : c.sourceUri,
        ]),
      );

      setEvidenceUploading(true);
      /** @type {{ id: string; uri: string; name: string; type: string }[]} */
      const uploaded = [];
      const failures = [];

      for (let i = 0; i < slice.length; i++) {
        const f = slice[i];
        const localUri = uriBySource[f.uri] || f.uri;
        const name = f.name || 'photo.jpg';
        const type = f.type || 'image/jpeg';
        try {
          const result = await uploadDeliveryEvidence({
            uri: localUri,
            name,
            type,
          });
          const url =
            (typeof result?.url === 'string' && result.url) ||
            (typeof result?.image?.url === 'string' && result.image.url) ||
            '';
          if (!url) {
            throw new Error('Upload succeeded but no image URL was returned.');
          }
          uploaded.push({
            id: `ev_${Date.now()}_${i}`,
            uri: url,
            name,
            type,
          });
        } catch (uploadErr) {
          failures.push(
            uploadErr instanceof Error ? uploadErr.message : String(uploadErr),
          );
        }
      }

      if (uploaded.length > 0) {
        setEvidence(prev =>
          [...prev, ...uploaded].slice(0, MAX_DELIVERY_EVIDENCE),
        );
      }
      if (failures.length > 0) {
        Alert.alert(
          'Upload incomplete',
          failures.length === 1
            ? failures[0]
            : `${failures.length} photo(s) failed to upload. Please try again.`,
        );
      }
    } catch (e) {
      if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      Alert.alert('Photos', e instanceof Error ? e.message : String(e));
    } finally {
      setEvidenceUploading(false);
    }
  };

  const removeEvidence = id => {
    setEvidence(prev => prev.filter(x => x.id !== id));
  };

  const submit = async () => {
    if (evidenceUploading) {
      Alert.alert('Please wait', 'Photos are still uploading.');
      return;
    }
    if (!confirmed) {
      Alert.alert(
        'Confirmation required',
        isPickup
          ? 'Confirm that the customer has collected this order from your shop.'
          : 'Confirm that the order was delivered to the customer.',
      );
      return;
    }
    setLoading(true);
    try {
      const u = await getStoredUser();
      const response = await emitSocketAck('order_delivered', {
        order_id: data.order_id,
        recipient: data.recipient,
        actor_type: data.actor_type || 'vendor',
        event_type: 'delivered',
        stage: 'order_delivered',
        meta: {
          ...(data.meta && typeof data.meta === 'object' ? data.meta : {}),
          delivered_confirmed: true,
          fulfillment: isPickup ? 'pickup' : 'delivery',
          delivery_evidence_count: evidence.length,
          delivery_evidence_files: evidence.map(e => ({
            file_name: e.name,
            mime_type: e.type,
            url: e.uri,
          })),
        },
        notes: data.notes || '',
        outcome: 'success',
        actor_id: u.id,
        app_role: 'vendor',
      });
      if (response.success) {
        dispatch(set_orderInfo(response.result));
        navigation.goBack();
      } else {
        Alert.alert(
          isPickup ? 'Could not confirm pickup' : 'Could not mark as delivered',
          response?.message || response?.error || 'Try again.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>


      {(
        <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
          {loading && <Spinner />}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.processingScrollContent,
              styles.acceptanceScrollPaddingBottom,
              { paddingTop: 15 },
            ]}
          >
            <View style={styles.processingCard}>
              <Text style={styles.processingSectionTitle}>
                {isPickup ? 'Confirm customer collected' : 'Mark as delivered'}
              </Text>
              <Text style={styles.processingSectionSubtitle}>
                {isPickup
                  ? 'Confirm the customer has collected this order from your shop.'
                  : 'Confirm the customer has received this order.'}
              </Text>
              <View style={styles.processingChecklist}>
                <ConfirmCheckbox
                  checked={confirmed}
                  onToggle={setConfirmed}
                  label={
                    isPickup
                      ? 'I confirm that the customer has collected this order from my shop.'
                      : 'I confirm that this order has been delivered to the customer.'
                  }
                  rowStyle={styles.processingCheckboxRow}
                />
              </View>
            </View>

            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>
                {isPickup ? 'Pickup evidence (Optional)' : 'Delivery evidence (Optional)'}
              </Text>
              <Text style={styles.processingFieldHint}>
                {isPickup
                  ? `Photos are optional. You can add proof of pickup (handoff at your shop), up to ${MAX_DELIVERY_EVIDENCE} images.`
                  : `Photos are optional. You can add proof of delivery (package / handoff), up to ${MAX_DELIVERY_EVIDENCE} images.`}
              </Text>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                horizontal
                nestedScrollEnabled
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.evidenceGalleryRow}
              >
                {evidence.map(item => (
                  <View key={item.id} style={styles.evidenceTile}>
                    <Image
                      source={{ uri: item.uri }}
                      style={styles.evidenceImage}
                      resizeMode="cover"
                    />
                    <Pressable
                      onPress={() => removeEvidence(item.id)}
                      style={({ pressed }) => [
                        styles.evidenceRemoveBtn,
                        pressed && styles.evidenceRemoveBtnPressed,
                      ]}
                      hitSlop={8}
                    >
                      <Text style={styles.evidenceRemoveText}>×</Text>
                    </Pressable>
                  </View>
                ))}
                {evidence.length < MAX_DELIVERY_EVIDENCE ? (
                  <Pressable
                    onPress={addEvidence}
                    disabled={evidenceUploading}
                    style={({ pressed }) => [
                      styles.evidenceAddTile,
                      pressed &&
                      !evidenceUploading &&
                      styles.evidenceAddTilePressed,
                      evidenceUploading && styles.evidenceAddTileDisabled,
                    ]}
                  >
                    {evidenceUploading ? (
                      <ActivityIndicator color="#0D8A4A" />
                    ) : (
                      <>
                        <Text style={styles.evidenceAddPlus}>+</Text>
                        <Text style={styles.evidenceAddLabel}>Add photo</Text>
                      </>
                    )}
                  </Pressable>
                ) : null}
              </ScrollView>
              <Text style={styles.evidenceCountLabel}>
                {evidenceUploading
                  ? 'Uploading photos…'
                  : `${evidence.length} / ${MAX_DELIVERY_EVIDENCE} photos`}
              </Text>
            </View>
          </ScrollView>

          <View
            style={[
              styles.actionBar,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              disabled={evidenceUploading || loading}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnSecondaryPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (evidenceUploading) {
                  Alert.alert('Please wait', 'Photos are still uploading.');
                  return;
                }
                Alert.alert(
                  isPickup ? 'Confirm collection' : 'Confirm delivery',
                  isPickup
                    ? 'Mark this order as collected by the customer?'
                    : 'Mark this order as delivered for the customer?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Confirm',
                      style: 'default',
                      onPress: submit,
                    },
                  ],
                );
              }}
              disabled={evidenceUploading || loading}
              style={({ pressed }) => [
                styles.btnAccept,
                pressed && styles.btnAcceptPressed,
              ]}
            >
              <Text style={styles.btnAcceptText}>Confirm</Text>
            </Pressable>
          </View>
        </FormKeyboardAvoiding>
      )}
    </>
  );
}

function ConfirmDelivery({ data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const navigation = useNavigation();
  const [loading, setLoading] = useState(false);
  const [handedOffForShipping, setHandedOffForShipping] = useState(false);
  const [withinCommittedTimeframe, setWithinCommittedTimeframe] =
    useState(false);

  useEffect(() => {
    connectChatSocket();
  }, []);

  const validateShipping = () => {
    if (!handedOffForShipping || !withinCommittedTimeframe) {
      Alert.alert(
        'Confirmations required',
        'Confirm both statements before you mark this order as shipping.',
      );
      return false;
    }
    return true;
  };

  const submitOrder = async () => {
    if (!validateShipping()) return;
    setLoading(!loading);
    const u = await getStoredUser();
    const response = await emitSocketAck('order_confirmed', {
      ...data,
      meta: JSON.stringify({ handedOffForShipping, withinCommittedTimeframe }),
      outcome: 'success',
      actor_id: u.id,
    });
    if (response.success) {
      dispatch(set_orderInfo(response.result));
      console.log("response - result", response.result);
      const orderItems = Array.isArray(response?.result?.order?.order_items)
        ? response.result.order.order_items
        : Array.isArray(response?.result?.order_items)
          ? response.result.order_items
          : [];

      const firstOrderItem = orderItems[0] ?? {};
      const orderItemId = firstOrderItem.id ?? firstOrderItem.order_item_id ?? null;
      const productId = firstOrderItem.product_id ?? firstOrderItem.productId ?? null;

      navigation.navigate("ShopReview", {
        shop: response.result.shop,
        order: {
          ...(response.result.order ?? {}),
          order_item_id: orderItemId,
          product_id: productId,
        },
        orderItemId,
        order_item_id: orderItemId,
        productId,
        product_id: productId,
      })
      // navigation.goBack();
    }
  };

  return (
    <>

      {(

        <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
          {loading && <Spinner />}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.processingScrollContent,
              styles.acceptanceScrollPaddingBottom,
              { paddingTop: 15 },
            ]}
          >
            {/* 1 — Commitments */}
            <View style={styles.processingCard}>
              <Text style={styles.processingSectionTitle}>
                Confirm Delivery & Release Payment
              </Text>
              <Text style={styles.processingSectionSubtitle}>
                Please confirm the following to release the escrow funds to the
                vendor:
              </Text>
              <View style={styles.processingChecklist}>
                <ConfirmCheckbox
                  checked={handedOffForShipping}
                  onToggle={setHandedOffForShipping}
                  label="I have received all items in the correct quantity."
                  rowStyle={styles.processingCheckboxRow}
                />
                <View style={styles.processingChecklistDivider} />
                <ConfirmCheckbox
                  checked={withinCommittedTimeframe}
                  onToggle={setWithinCommittedTimeframe}
                  label="The items are in good condition and match the description."
                  rowStyle={styles.processingCheckboxRow}
                />
              </View>
            </View>

            {/* 4 — Disclaimer */}
            <View style={[styles.processingCard, styles.acceptDisclaimerCard]}>
              <Text style={styles.acceptIntroText}>
                Warning: Once you confirm, funds will be released to the vendor
                and this order cannot be disputed.
              </Text>
            </View>
          </ScrollView>
          <View
            style={[
              styles.actionBar,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              onPress={() => {
                Alert.alert('link to dispute screen');
              }}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnSecondaryPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>Raise Dispute</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Alert.alert(
                  'Confirm order',
                  'Once you confirm, the escrow funds will be released to the vendor.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Confirm',
                      style: 'default',
                      onPress: submitOrder,
                    },
                  ],
                );
              }}
              style={({ pressed }) => [
                styles.btnAccept,
                pressed && styles.btnAcceptPressed,
              ]}
            >
              <Text style={styles.btnAcceptText}>Confirm Delivery</Text>
            </Pressable>
          </View>
        </FormKeyboardAvoiding>
      )}
    </>
  );
}

/** Vendor cancels an accepted / in-progress order (not the same as declining at acceptance). */
function VendorCancelOrder({ data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const navigation = useNavigation();
  // const [loading, setLoading] = useState(false);
  const [cancelReason, setCancelReason] = useState(null);
  const [otherReason, setOtherReason] = useState('');
  const [note, setNote] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    connectChatSocket();
  }, []);

  const validate = () => {
    if (!cancelReason) {
      Alert.alert(
        'Reason required',
        'Select why you are cancelling this order.',
      );
      return false;
    }
    if (cancelReason === 'other' && !otherReason.trim()) {
      Alert.alert(
        'Details required',
        'Briefly explain why you are cancelling.',
      );
      return false;
    }
    if (!confirmCancel) {
      Alert.alert(
        'Confirmation required',
        'Confirm that you want to cancel this order for the customer.',
      );
      return false;
    }
    return true;
  };

  const submitCancellation = async () => {
    if (!validate()) return;

    setSubmitting(true);
    try {
      const u = await getStoredUser();
      const reason =
        cancelReason === 'other' ? otherReason.trim() : cancelReason;
      const response = await emitSocketAck('order_cancelled', {
        ...data,
        meta: {
          ...(data.meta && typeof data.meta === 'object' ? data.meta : {}),
          reason,
          cancel_reason_code: cancelReason,
          cancelled_by: 'vendor',
        },
        notes:
          note.trim() || (cancelReason === 'other' ? otherReason.trim() : ''),
        outcome: 'success',
        actor_id: u.id,
      });
      if (response.success) {
        dispatch(set_orderInfo(response.result));
        navigation.goBack();
      } else {
        Alert.alert(
          'Cancellation failed',
          response?.message ||
          response?.error ||
          'Could not cancel this order. Try again.',
        );
      }
    } catch (e) {
      Alert.alert(
        'Cancellation failed',
        e instanceof Error ? e.message : String(e),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const onPressConfirm = () => {
    if (!validate()) return;
    Alert.alert(
      'Cancel order',
      'This order will be cancelled for your shop and the customer will be notified. You cannot undo this from the app.',
      [
        { text: 'Keep order', style: 'cancel' },
        {
          text: 'Cancel order',
          style: 'destructive',
          onPress: submitCancellation,
        },
      ],
    );
  };

  return (
    <>

      {(

        <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
          {submitting && <Spinner />}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.processingScrollContent,
              styles.acceptanceScrollPaddingBottom,
              { paddingTop: 15 },
            ]}
          >
            <View style={styles.processingCard}>
              <Text style={styles.processingSectionTitle}>Cancel order</Text>
              <Text style={styles.processingSectionSubtitle}>
                Tell the customer why you cannot complete this order. They may
                receive a refund according to Deedyte policy.
              </Text>
            </View>

            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>
                Cancellation reason
              </Text>
              <Text style={styles.processingFieldHint}>
                Choose the reason that best matches your situation.
              </Text>
              <Dropdown
                style={styles.processingDropdown}
                containerStyle={styles.dropdownContainer}
                placeholderStyle={styles.placeholderStyle}
                selectedTextStyle={styles.selectedTextStyle}
                itemTextStyle={styles.itemTextStyle}
                inputSearchStyle={styles.inputSearchStyle}
                iconStyle={styles.iconStyle}
                data={VendorRejectReason}
                search
                maxHeight={320}
                labelField="label"
                valueField="value"
                placeholder="Select reason"
                searchPlaceholder="Search reasons..."
                value={cancelReason}
                onChange={item => setCancelReason(item.value)}
              />
            </View>

            {cancelReason === 'other' ? (
              <View style={styles.processingCard}>
                <Text style={styles.processingFieldLabel}>Other reason</Text>
                <TextInput
                  style={[styles.textInput, styles.acceptanceFormInput]}
                  placeholder="Describe the reason"
                  onChangeText={setOtherReason}
                />
              </View>
            ) : null}

            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>
                Message to customer (optional)
              </Text>
              <Text style={styles.processingFieldHint}>
                Extra context shown in order history or support.
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  styles.textInputMultiline,
                  styles.acceptanceFormInput,
                ]}
                multiline
                placeholder="Add optional notes…"
                value={note}
                onChangeText={setNote}
              />
            </View>

            <View style={styles.processingCard}>
              <View style={styles.processingChecklist}>
                <ConfirmCheckbox
                  checked={confirmCancel}
                  onToggle={setConfirmCancel}
                  label="I understand this order will be cancelled and the customer will be notified."
                  rowStyle={styles.processingCheckboxRow}
                />
              </View>
            </View>
          </ScrollView>

          <View
            style={[
              styles.actionBar,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              disabled={submitting}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnSecondaryPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>Keep order</Text>
            </Pressable>
            <Pressable
              onPress={onPressConfirm}
              disabled={submitting}
              style={({ pressed }) => [
                styles.btnReject,
                pressed && styles.btnRejectPressed,
              ]}
            >
              <Text style={styles.btnRejectText}>
                {submitting ? 'Cancelling…' : 'Cancel order'}
              </Text>
            </Pressable>
          </View>
        </FormKeyboardAvoiding>
      )}
    </>
  );
}

/** Customer cancels before / during fulfillment (escrow cancel delivery). */
function CancelOrder({ data }) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const navigation = useNavigation();

  const [cancelReason, setCancelReason] = useState(null);
  const [otherReason, setOtherReason] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const postShipment = Boolean(data?.post_shipment);
  const unpaid = Boolean(data?.unpaid);
  const orderTotal = Number(data?.order_total ?? 0);
  const restockingFee = Number(data?.restocking_fee ?? 0);
  const refundAmount = Math.max(0, orderTotal - restockingFee);

  useEffect(() => {
    connectChatSocket();
  }, []);

  const validate = () => {
    if (!cancelReason) {
      Alert.alert(
        'Reason required',
        'Select why you are cancelling this order.',
      );
      return false;
    }
    if (cancelReason === 'other' && !otherReason.trim()) {
      Alert.alert(
        'Details required',
        'Briefly describe your reason for cancelling.',
      );
      return false;
    }
    if (!confirmCancel) {
      Alert.alert(
        'Confirmation required',
        'Confirm that you want to cancel this order.',
      );
      return false;
    }
    return true;
  };

  const submitCancellation = async () => {
    if (!validate()) return;
    setSubmitting(true);
    try {
      const u = await getStoredUser();
      const reason =
        cancelReason === 'other' ? otherReason.trim() : cancelReason;
      const response = await emitSocketAck('order_cancelled', {
        ...data,
        meta: {
          ...(data.meta && typeof data.meta === 'object' ? data.meta : {}),
          reason,
          cancel_reason_code: cancelReason,
          post_shipment: postShipment,
          unpaid,
          order_total: orderTotal,
          restocking_fee: restockingFee,
          refund_amount: refundAmount,
        },
        notes: cancelReason === 'other' ? otherReason.trim() : '',
        outcome: 'success',
        actor_id: u.id,
      });
      if (response.success) {
        dispatch(set_orderInfo(response.result));
        navigation.goBack();
      } else {
        Alert.alert(
          'Cancellation failed',
          response?.message ||
          response?.error ||
          'Could not cancel this order. Try again.',
        );
      }
    } catch (e) {
      Alert.alert(
        'Cancellation failed',
        e instanceof Error ? e.message : String(e),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const onPressConfirm = () => {
    if (!validate()) return;

    if (unpaid) {
      Alert.alert(
        'Cancel order',
        'You have not paid for this order. Cancelling it will close the order, and no refund is due.',
        [
          { text: 'Keep order', style: 'cancel' },
          {
            text: 'Confirm cancellation',
            style: 'destructive',
            onPress: submitCancellation,
          },
        ],
      );
      return;
    }

    if (postShipment) {
      Alert.alert(
        'Cancel delivery',
        `The vendor has already packed and shipped your order.\n\nA restocking fee of ₦${restockingFee.toLocaleString()} may be deducted from your refund.\n\nEstimated refund: ₦${refundAmount.toLocaleString()}`,
        [
          { text: 'Keep order', style: 'cancel' },
          {
            text: 'Confirm cancellation',
            style: 'destructive',
            onPress: submitCancellation,
          }
          // ,
          // {
          //   text: 'Raise dispute instead',
          //   onPress: () =>
          //     navigation.navigate('Open-dispute', {
          //       orderId: data?.order_id,
          //     }),
          // },
        ],
      );
      return;
    }

    Alert.alert('Cancel order', 'Are you sure you want to cancel this order?', [
      { text: 'Keep order', style: 'cancel' },
      {
        text: 'Confirm cancellation',
        style: 'destructive',
        onPress: submitCancellation,
      },
    ]);
  };

  return (
    <>

      {(

        <FormKeyboardAvoiding style={[styles.cnt, styles.processingRoot]}>
          {submitting && <Spinner />}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.processingScrollContent,
              styles.acceptanceScrollPaddingBottom,
              { paddingTop: 15 },
            ]}
          >
            <View style={styles.processingCard}>
              <Text style={styles.processingSectionTitle}>
                Order cancellation
              </Text>
              <Text style={styles.processingSectionSubtitle}>
                {unpaid
                  ? 'You have not paid for this order yet. Cancelling it will close the order. No refund is due.'
                  : postShipment
                    ? 'This order is already in transit. Cancelling may reduce your refund.'
                    : 'Tell us why you want to cancel. The vendor will be notified.'}
              </Text>
            </View>

            {postShipment ? (
              <View
                style={[
                  styles.processingCard,
                  styles.acceptDisclaimerCard,
                  { backgroundColor: '#fff' },
                ]}
              >
                <Text style={styles.acceptIntroText}>
                  Restocking fee (est.): ₦{restockingFee.toLocaleString()}
                  {'\n'}
                  Estimated refund: ₦{refundAmount.toLocaleString()}
                </Text>
              </View>
            ) : null}

            <View style={styles.processingCard}>
              <Text style={styles.processingFieldLabel}>
                Cancellation reason
              </Text>
              <Text style={styles.processingFieldHint}>
                Select the option that best describes your situation.
              </Text>
              <Dropdown
                style={styles.processingDropdown}
                containerStyle={styles.dropdownContainer}
                placeholderStyle={styles.placeholderStyle}
                selectedTextStyle={styles.selectedTextStyle}
                itemTextStyle={styles.processingDropdownItem}
                iconStyle={styles.iconStyle}
                data={CANCEL_ORDER_REASONS}
                maxHeight={320}
                labelField="label"
                valueField="value"
                placeholder="Select reason"
                value={cancelReason}
                onChange={item => setCancelReason(item.value)}
              />
            </View>

            {cancelReason === 'other' ? (
              <View style={styles.processingCard}>
                <Text style={styles.processingFieldLabel}>Other reason</Text>
                <TextInput
                  style={[
                    styles.textInput,
                    styles.textInputMultiline,
                    styles.acceptanceFormInput,
                  ]}
                  multiline
                  placeholder="Describe why you are cancelling…"
                  value={otherReason}
                  onChangeText={setOtherReason}
                />
              </View>
            ) : null}

            <View style={styles.processingCard}>
              <View style={styles.processingChecklist}>
                <ConfirmCheckbox
                  checked={confirmCancel}
                  onToggle={setConfirmCancel}
                  label={
                    unpaid
                      ? 'I understand this unpaid order will be cancelled. No payment has been made, so no refund is due.'
                      : 'I understand this order will be cancelled and I may receive a partial refund depending on order status.'
                  }
                  rowStyle={styles.processingCheckboxRow}
                />
              </View>
            </View>
          </ScrollView>

          <View
            style={[
              styles.actionBar,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              disabled={submitting}
              style={({ pressed }) => [
                styles.btnSecondary,
                pressed && styles.btnSecondaryPressed,
              ]}
            >
              <Text style={styles.btnSecondaryText}>Keep order</Text>
            </Pressable>
            <Pressable
              onPress={onPressConfirm}
              disabled={submitting}
              style={({ pressed }) => [
                styles.btnReject,
                pressed && styles.btnRejectPressed,
              ]}
            >
              <Text style={styles.btnRejectText}>
                {submitting ? 'Cancelling…' : 'Confirm cancellation'}
              </Text>
            </Pressable>
          </View>
        </FormKeyboardAvoiding>
      )}
    </>
  );
}

function Spinner() {
  return (
    <>
      <View
        style={{
          height: '100%',
          width: '100%',
          position: 'absolute',
          top: 0,
          backgroundColor: 'rgba(0,0,0,0.3)',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000
        }}
      >
        <ActivityIndicator size="large" color="green" />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  cnt: {
    flex: 1,
    // backgroundColor: '#FFFFFF',
  },
  processingRoot: {
    backgroundColor: '#F2F3F5',
  },
  processingScrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  acceptanceScrollPaddingBottom: {
    paddingBottom: 100,
  },
  acceptanceFormInput: {
    borderRadius: 7,
    borderColor: '#DCDCE0',
  },
  acceptDisclaimerCard: {
    backgroundColor: '#F8F9FA',
    borderColor: '#ECECEF',
  },
  processingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    padding: 16,
    marginBottom: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E6E7EB',
  },
  processingSectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111111',
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  processingSectionSubtitle: {
    fontSize: 13,
    fontWeight: '400',
    color: '#5C5C66',
    lineHeight: 19,
    marginBottom: 14,
  },
  processingChecklist: {
    backgroundColor: '#F8F9FA',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#ECECEF',
    overflow: 'hidden',
  },
  processingChecklistDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E2E2E6',
    marginLeft: 46,
  },
  processingCheckboxRow: {
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  processingFieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111111',
    marginBottom: 4,
  },
  processingFieldHint: {
    fontSize: 12,
    fontWeight: '400',
    color: '#6B6B76',
    lineHeight: 17,
    marginBottom: 12,
  },
  processingDropdown: {
    minHeight: 50,
    borderColor: '#DCDCE0',
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 14,
    backgroundColor: '#FAFAFA',
  },
  processingDropdownItem: {
    fontSize: 14,
    color: '#111111',
  },
  shippingTrackingLabel: {
    marginTop: 16,
  },
  evidenceGalleryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    paddingRight: 4,
  },
  evidenceTile: {
    width: 104,
    height: 104,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#ECECEF',
    borderWidth: 1,
    borderColor: '#DCDCE0',
  },
  evidenceImage: {
    width: '100%',
    height: '100%',
  },
  evidenceRemoveBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  evidenceRemoveBtnPressed: {
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  evidenceRemoveText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 20,
    marginTop: -1,
  },
  evidenceAddTile: {
    width: 104,
    height: 104,
    borderRadius: 7,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#0D8A4A',
    backgroundColor: '#F0FAF4',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  evidenceAddTilePressed: {
    backgroundColor: '#DCEFE6',
  },
  evidenceAddTileDisabled: {
    opacity: 0.6,
  },
  evidenceAddPlus: {
    fontSize: 28,
    fontWeight: '300',
    color: '#0D8A4A',
    lineHeight: 32,
  },
  evidenceAddLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0D8A4A',
    marginTop: 2,
    textAlign: 'center',
  },
  evidenceCountLabel: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: '500',
    color: '#6B6B76',
  },
  actionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E2E6',
  },
  btnAccept: {
    flex: 1,
    height: 44,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0D8A4A',
  },
  btnAcceptPressed: {
    backgroundColor: '#0A6B3A',
  },
  btnAcceptText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  btnSecondary: {
    flex: 1,
    height: 44,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5F5F5',
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  btnSecondaryPressed: {
    backgroundColor: '#EBEBEB',
  },
  btnSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111111',
  },
  btnReject: {
    flex: 1,
    height: 44,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#C62828',
  },
  btnRejectPressed: {
    backgroundColor: '#A01A1A',
  },
  btnRejectText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  dropdownBlock: {
    width: '95%',
    alignSelf: 'center',
  },
  dropdown: {
    minHeight: 52,
    borderColor: '#E0E0E0',
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 14,
    backgroundColor: '#FAFAFA',
    marginTop: 8,
  },
  dropdownContainer: {
    borderRadius: 7,
    borderColor: '#E0E0E0',
    borderWidth: 1,
  },
  placeholderStyle: {
    fontSize: 14,
    color: '#999999',
  },
  selectedTextStyle: {
    fontSize: 14,
    color: '#111111',
    fontWeight: '600',
  },
  itemTextStyle: {
    fontSize: 14,
    textTransform: 'capitalize',
    color: '#111111',
  },
  inputSearchStyle: {
    height: 44,
    fontSize: 14,
    borderRadius: 7,
    borderColor: '#E0E0E0',
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  iconStyle: {
    width: 20,
    height: 20,
    tintColor: '#999999',
  },
  errorText: {
    marginTop: 8,
    fontSize: 13,
    color: '#C62828',
    fontWeight: '500',
  },
  inputCnt: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginVertical: 8,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111111',
    marginBottom: 8,
  },
  acceptIntroText: {
    fontSize: 14,
    fontWeight: '400',
    color: '#333333',
    lineHeight: 22,
  },
  shippingNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 12,
    padding: 12,
    borderRadius: 7,
    backgroundColor: '#FFFBEB',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#F59E0B',
  },
  shippingNoticeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#92400E',
    marginBottom: 4,
  },
  shippingNoticeText: {
    fontSize: 13,
    fontWeight: '400',
    color: '#78350F',
    lineHeight: 20,
  },
  textInput: {
    borderColor: '#E0E0E0',
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: '#111111',
    backgroundColor: '#FAFAFA',
  },
  textInputMultiline: {
    height: 100,
    textAlignVertical: 'top',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  checkboxRowPressed: {
    opacity: 0.75,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    backgroundColor: '#FAFAFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: '#0D8A4A',
    borderColor: '#0D8A4A',
  },
  checkboxMark: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  checkboxLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: '#111111',
  },
});
