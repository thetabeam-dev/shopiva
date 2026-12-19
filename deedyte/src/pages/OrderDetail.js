import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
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
import Icon from 'react-native-vector-icons/Ionicons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useProfile } from '../context/ProfileContext';
import { payAcceptedOrder } from '../api/buyer';
import { fetchWallet } from '../api/user';
import { formatNaira } from '../utils/formatNaira';
import { formatShippingAddress } from '../utils/shippingAddress';
import { ProductCardMedia } from '../components/ProductCardMedia';
import {
  fetchBuyerOrder,
  fetchOwnerShops,
  fetchShopDetails,
  fetchShopOrderDetail,
  fetchShopOwner,
} from '../api';
import { useDispatch, useSelector } from 'react-redux';
import { getStoredUser } from '../auth/session';
import { connectChatSocket, emitSocketAck } from '../socket/chatSocket';
import { set_orderInfo } from '../../redux/order';
import {
  ESCROW_STATUS_THEME,
  STATUS_THEME,
  PAY_THEME,
  COLOR,
} from '../utils/statusTheme';
import { set_disputeInfo } from '../../redux/dispute';
import { MessageIconBadge, useUnreadMessageCount } from '../components/UnreadMessageBadge';
import { isOrderPickupFulfillment } from '../utils/orderFulfillment';

const SHIPPING_METHOD_OPTIONS = [
  { label: 'Third-party logistics partner', value: 'third_party_logistics' },
  { label: 'Dispatch rider', value: 'dispatch_rider' },
  { label: 'Courier service', value: 'courier_service' },
  { label: 'Bus transport / waybill', value: 'bus_waybill' },
  { label: 'Self delivery', value: 'self_delivery' },
  { label: 'Customer pickup', value: 'customer_pickup' },
];

const FULFILLMENT_TIMEFRAME_OPTIONS = [
  { label: 'Within 24 hours (today)', value: '24_hrs' },
  { label: 'Within 48 hours (tomorrow)', value: '48_hrs' },
  { label: 'Within 72 hours (3 days)', value: '72_hrs' },
  { label: 'Within 96 hours (4 days)', value: '96_hrs' },
  { label: 'Within 120 hours (5 days)', value: '120_hrs' },
  { label: 'Within 144 hours (6 days)', value: '144_hrs' },
  { label: 'Within 168 hours (7 days)', value: '168_hrs' },
];

const VENDOR_EDITABLE_SHIPPING_STATUSES = new Set([
  'order_shipping',
  'order_out_for_delivery',
  'order_delivered',
]);

function shippingUsesTrackingId(method) {
  const key = String(method ?? '').trim();
  return key !== '' && key !== 'self_delivery' && key !== 'customer_pickup';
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

function optionLabel(options, value) {
  return options.find(o => o.value === value)?.label ?? null;
}

function parseEventMeta(meta) {
  if (meta == null) return {};
  if (typeof meta === 'object')
    return /** @type {Record<string, unknown>} */ (meta);
  if (typeof meta === 'string') {
    try {
      const parsed = JSON.parse(meta);
      return parsed && typeof parsed === 'object'
        ? /** @type {Record<string, unknown>} */ (parsed)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function initialsOf(name) {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function pickStr(obj, keys) {
  if (!obj || typeof obj !== 'object') return '';
  for (const k of keys) {
    const v = /** @type {Record<string, unknown>} */ (obj)[k];
    if (v == null) continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return '';
}

function parseShippingAddress(input) {
  let obj = null;

  if (input && typeof input === 'object') {
    obj = /** @type {Record<string, unknown>} */ (input);
  } else if (typeof input === 'string') {
    const s = input.trim();
    if (!s || s === '—') {
      return emptyAddress();
    }
    if (s.startsWith('{') || s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s);
        if (parsed && typeof parsed === 'object') {
          obj = /** @type {Record<string, unknown>} */ (parsed);
        }
      } catch {
        /* fall through to plain string */
      }
    }
    if (!obj) {
      return { ...emptyAddress(), text: s };
    }
  } else {
    return emptyAddress();
  }

  // Some payloads wrap a flat string: { address: "..." }
  const flat = pickStr(obj, ['address', 'summary']);
  const recipient = pickStr(obj, ['fullName', 'name', 'recipient', 'receiver']);
  const phone = pickStr(obj, ['phone', 'phoneNumber', 'mobile']);
  const email = pickStr(obj, ['email']);
  const street = pickStr(obj, [
    'street_address',
    'street',
    'address1',
    'addressLine1',
    'line1',
    'street1',
    'area_1',
  ]);
  const street2 = pickStr(obj, [
    'area_2',
    'address2',
    'addressLine2',
    'line2',
    'apartment',
    'suite',
  ]);
  const city = pickStr(obj, ['city', 'town', 'locality']);
  const state = pickStr(obj, ['state', 'region', 'province', 'stateName']);
  const zip = pickStr(obj, [
    'zip',
    'postalCode',
    'postcode',
    'zipcode',
    'postal_code',
  ]);
  const country = pickStr(obj, ['country', 'countryName']);

  const cityStateZip = [city, state, zip].filter(Boolean).join(', ');
  const lines = [street, street2, cityStateZip, country].filter(Boolean);
  const text = lines.length > 0 ? lines.join('\n') : flat || '—';

  return {
    recipient,
    phone,
    email,
    street,
    street2,
    city,
    state,
    zip,
    country,
    text,
  };
}

function emptyAddress() {
  return {
    recipient: '',
    phone: '',
    email: '',
    street: '',
    street2: '',
    city: '',
    state: '',
    zip: '',
    country: '',
    text: '—',
  };
}

function StatusPill({ theme, label }) {
  return (
    <View style={[styles.pill, { backgroundColor: theme.bg }]}>
      <View style={[styles.pillDot, { backgroundColor: theme.dot }]} />
      <Text style={[styles.pillText, { color: theme.text }]}>
        {label ?? theme.label}
      </Text>
    </View>
  );
}

function SectionLabel({ children }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

function SummaryRow({ icon, label, value, last, multiline }) {
  return (
    <View style={[styles.summaryRow, multiline && styles.summaryRowMultiline, last && styles.summaryRowLast]}>
      <Icon
        name={icon}
        size={18}
        color={COLOR.MUTED}
        style={styles.summaryIcon}
      />
      <Text style={styles.summaryLabel}>{label}</Text>
      <View style={styles.summaryValue}>
        {typeof value === 'string' || typeof value === 'number' ? (
          <Text
            {...(multiline ? {} : { numberOfLines: 1, ellipsizeMode: 'tail' })}
            style={[
              styles.summaryValueText,
              multiline && styles.summaryValueMultiline,
              {
                textTransform:
                  String(label).toLowerCase() === 'logistics provider'
                    ? 'uppercase'
                    : 'capitalize',
              },
            ]}
          >
            {String(value)}
          </Text>
        ) : (
          value
        )}
      </View>
    </View>
  );
}

function MoneyRow({ label, value, bold, muted, slashFrom }) {
  const showSlash = Number(slashFrom) > 0;
  return (
    <View style={styles.moneyRow}>
      <Text style={[styles.moneyLabel, muted && styles.moneyLabelMuted]}>
        {label}
      </Text>
      {showSlash ? (
        <View style={styles.moneySlashWrap}>
          <Text style={[styles.moneyValue, bold && styles.moneyValueBold]}>
            {value}
          </Text>
          <Text style={styles.moneySlashPrice}>{formatNaira(Number(slashFrom))}</Text>
        </View>
      ) : (
        <Text style={[styles.moneyValue, bold && styles.moneyValueBold]}>
          {value}
        </Text>
      )}
    </View>
  );
}

const PAYOUT_HOLD_MS = 24 * 60 * 60 * 1000;
/** Must match ORDER_COMMISSION_RATE in node/src/socket/order.ts. */
const APP_COMMISSION_RATE = 0.03;

const ORDER_PROGRESS_STEPS = [
  { label: 'Pending', icon: 'time-outline', statuses: ['unpaid', 'payment_received'] },
  { label: 'Accepted', icon: 'checkmark-done-outline', statuses: ['order_accepted'] },
  { label: 'Processing', icon: 'cube-outline', statuses: ['order_processing'] },
  { label: 'Shipping', icon: 'boat-outline', statuses: ['order_shipping'] },
  { label: 'Out For PickUp', icon: 'car-outline', statuses: ['order_out_for_delivery'] },
  { label: 'Delivered', icon: 'bag-check-outline', statuses: ['order_delivered'] },
  { label: 'Confirmed', icon: 'shield-checkmark-outline', statuses: ['order_confirmed'] },
  { label: 'Completed', icon: 'wallet-outline', statuses: ['order_completed'] },
];

/** Pickup orders skip the Shipping step; ready/out statuses share one pickup step. */
function orderProgressSteps(isPickup) {
  if (!isPickup) return ORDER_PROGRESS_STEPS;
  return [
    { label: 'Pending', icon: 'time-outline', statuses: ['unpaid', 'payment_received'] },
    { label: 'Accepted', icon: 'checkmark-done-outline', statuses: ['order_accepted'] },
    { label: 'Processing', icon: 'cube-outline', statuses: ['order_processing'] },
    {
      label: 'Ready for Pickup',
      icon: 'storefront-outline',
      statuses: ['order_shipping', 'order_out_for_delivery'],
    },
    { label: 'Delivered', icon: 'bag-check-outline', statuses: ['order_delivered'] },
    { label: 'Confirmed', icon: 'shield-checkmark-outline', statuses: ['order_confirmed'] },
    { label: 'Completed', icon: 'wallet-outline', statuses: ['order_completed'] },
  ];
}

function orderProgressIndex(statusKey, steps) {
  const key = String(statusKey ?? '').toLowerCase();
  return steps.findIndex(step => step.statuses.includes(key));
}

function OrderProgress({ statusKey, isPickup = false }) {
  const steps = orderProgressSteps(isPickup);
  const current = orderProgressIndex(statusKey, steps);
  const stopped = ['order_cancelled', 'order_rejected', 'order_disputed'].includes(
    String(statusKey ?? '').toLowerCase(),
  );
  const reached = index => !stopped && current >= index;
  const topCount = Math.min(4, steps.length);
  const topRow = steps.slice(0, topCount).map((step, index) => ({ step, index }));
  const bottomRow = steps
    .slice(topCount)
    .map((step, offset) => ({ step, index: offset + topCount }))
    .reverse();

  const renderStep = ({ step, index }, { lineToLeft = false, drop = false } = {}) => {
    const done = !stopped && current >= 0 && index < current;
    const active = !stopped && index === current;
    const nextIndex = index + 1;
    const showSideLine = nextIndex < steps.length && (lineToLeft || index < topCount - 1);
    return (
      <View key={step.label} style={styles.progressItem}>
        {showSideLine ? (
          <View
            style={[
              lineToLeft ? styles.progressLineLeft : styles.progressLine,
              reached(nextIndex) && styles.progressLineOn,
            ]}
          />
        ) : null}
        {drop ? (
          <View style={[styles.progressDrop, reached(topCount) && styles.progressLineOn]} />
        ) : null}
        <View
          style={[
            styles.progressIcon,
            done && styles.progressIconDone,
            active && styles.progressIconActive,
          ]}
        >
          <Icon
            name={active ? step.icon.replace('-outline', '') : step.icon}
            size={22}
            color={done || active ? '#FFFFFF' : '#9CA3AF'}
          />
        </View>
        <Text
          style={[
            styles.progressLabel,
            (done || active) && styles.progressLabelOn,
          ]}
          numberOfLines={1}
        >
          {step.label}
        </Text>
      </View>
    );
  };

  return (
    <View style={styles.progressSection}>
      <SectionLabel>Order progress</SectionLabel>
      <Text style={styles.progressSubtitle}>Track where your order is right now</Text>
      <View style={styles.progressCard}>
        <View style={[styles.progressRow, styles.progressRowGap]}>
          {topRow.map(item => renderStep(item, { drop: item.index === topCount - 1 && bottomRow.length > 0 }))}
        </View>
        <View style={styles.progressRow}>
          {bottomRow.length < topRow.length ? <View style={styles.progressSpacer} /> : null}
          {bottomRow.map(item => renderStep(item, { lineToLeft: item.index < steps.length - 1 }))}
        </View>
      </View>
      {stopped ? (
        <Text style={styles.progressStopped}>
          {STATUS_THEME[statusKey]?.label
            ? `This order is ${STATUS_THEME[statusKey].label.toLowerCase()}.`
            : 'This order is no longer moving through the usual steps.'}
        </Text>
      ) : null}
    </View>
  );
}

function orderTurnHint(role, statusKey, awaitingBuyerPayment, eventCount, needsAcceptance = false) {
  const vendor = role === 'vendor';
  const status = String(statusKey ?? '').toLowerCase();
  if (status === 'order_cancelled' || status === 'order_rejected') {
    return 'This order is closed. The button below does not need an action.';
  }
  if (status === 'order_disputed') {
    return 'A dispute is open. Press the button below to view it.';
  }
  if (vendor && needsAcceptance && status === 'payment_received') {
    return 'Your turn. Press Accept or Reject below to respond to this order.';
  }
  if (vendor && status === 'payment_received' && !needsAcceptance) {
    return 'This invoice was already priced and paid. Press the button below to start processing.';
  }
  if (vendor && status === 'order_accepted' && awaitingBuyerPayment) {
    return 'Waiting on the buyer to pay. The button below is not your action yet.';
  }
  if (vendor && ['order_accepted', 'order_processing', 'order_shipping', 'order_out_for_delivery'].includes(status)) {
    return 'Your turn. Press the button below to move this order to the next step.';
  }
  if (!vendor && awaitingBuyerPayment) {
    return 'Your turn. Press the button below to pay for this order.';
  }
  if (!vendor && status === 'order_delivered') {
    return 'Your turn. Press the button below to confirm you received this order.';
  }
  if (!vendor && status === 'unpaid') {
    return 'Waiting on the shop to set the shipping fee before you can pay.';
  }
  if (vendor && (status === 'order_delivered' || status === 'order_confirmed')) {
    return 'Waiting on the buyer. You will be notified when it is your turn.';
  }
  if (!vendor && status === 'order_confirmed') {
    return 'Happy with your order? Release the funds to the vendor below, or they will be released automatically when the countdown ends.';
  }
  if (status === 'order_completed') {
    return 'This order is complete. Funds have been released to the vendor.';
  }
  if (status === 'order_confirmed') {
    return 'No action is needed. This order is wrapping up.';
  }
  return vendor
    ? 'Waiting on the buyer. You will be notified when it is your turn.'
    : 'Waiting on the shop. You will be notified when it is your turn.';
}

/** When confirmed funds auto-release: buyer's confirmation time plus the hold period. */
function releaseDeadlineMs(orderInfo) {
  const events = Array.isArray(orderInfo?.order_events) ? orderInfo.order_events : [];
  const confirmedAt = events
    .filter((e) => String(e?.stage ?? '') === 'order_confirmed')
    .map((e) => new Date(e.created_at).getTime())
    .filter(Number.isFinite)
    .reduce((max, t) => Math.max(max, t), NaN);
  const start = Number.isFinite(confirmedAt)
    ? confirmedAt
    : new Date(orderInfo?.order?.updated_at).getTime();
  return Number.isFinite(start) ? start + PAYOUT_HOLD_MS : NaN;
}

function releaseCountdownLabel(deadlineMs, nowMs) {
  if (!Number.isFinite(deadlineMs)) return '';
  const remaining = deadlineMs - nowMs;
  if (remaining <= 0) return 'Releasing funds to the vendor…';
  const hours = Math.floor(remaining / (60 * 60 * 1000));
  const minutes = Math.floor((remaining % (60 * 60 * 1000)) / (60 * 1000));
  const seconds = Math.floor((remaining % (60 * 1000)) / 1000);
  const parts = hours > 0
    ? `${hours}h ${minutes}m ${seconds}s`
    : minutes > 0
      ? `${minutes}m ${seconds}s`
      : `${seconds}s`;
  return `Funds auto-release to the vendor in ${parts}`;
}

export default function OrderDetailScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const route = useRoute();
  const auth = useSelector(s => s.auth);
  const order = route.params?.order;
  const orderIdParam =
    route.params?.orderId ??
    route.params?.order_id ??
    order?.order_id ??
    order?.orderId ??
    order?.id ??
    null;
  const [statusKey, setStatusKey] = useState(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editShippingOpen, setEditShippingOpen] = useState(false);
  const [editShippingSaving, setEditShippingSaving] = useState(false);
  const [editShippingMethod, setEditShippingMethod] = useState(null);
  const [editEstimatedDelivery, setEditEstimatedDelivery] = useState(null);
  const [editLogisticProvider, setEditLogisticProvider] = useState('');
  const [editTrackingPhone, setEditTrackingPhone] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [shopContactPhone, setShopContactPhone] = useState('');
  const [cancelledModalOpen, setCancelledModalOpen] = useState(false);
  const [statusInfoOpen, setStatusInfoOpen] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const { orderInfo } = useSelector(s => s.orderInfo);
  const unreadMessages = useUnreadMessageCount(
    orderInfo?.order?.id ?? orderInfo?.order?.order_id ?? orderIdParam,
  );
  const dispatch = useDispatch();
  const { user } = useProfile();
  const awaitingBuyerPayment =
    statusKey === 'order_accepted' &&
    String(orderInfo?.order?.payment_status ?? '').toLowerCase() === 'unpaid';
  const autoPayStarted = useRef(false);
  const onMakePaymentRef = useRef(() => { });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const escrowCharge = Number(orderInfo?.order?.escrow_fee ?? 0);
  const [releasingFunds, setReleasingFunds] = useState(false);
  const releaseAtMs = useMemo(() => releaseDeadlineMs(orderInfo), [orderInfo]);

  useEffect(() => {
    if (statusKey !== 'order_confirmed') return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [statusKey]);

  useEffect(() => {
    if (!route.params?.autoPay || autoPayStarted.current) return;
    if (!awaitingBuyerPayment) return;
    if (String(orderInfo?.order?.id ?? '') !== String(orderIdParam ?? '')) return;
    autoPayStarted.current = true;
    onMakePaymentRef.current();
  }, [route.params?.autoPay, awaitingBuyerPayment, orderInfo?.order?.id, orderIdParam]);

  useEffect(() => {
    connectChatSocket();
  }, []);

  const isOrderCancelled = statusKey === 'order_cancelled';

  const cancellationDetails = useMemo(() => {
    if (!isOrderCancelled) return null;

    const events = Array.isArray(orderInfo?.order_events)
      ? orderInfo.order_events
      : [];
    const cancelEvent = [...events].reverse().find(e => {
      const stage = String(e?.stage ?? '').toLowerCase();
      const type = String(e?.event_type ?? '').toLowerCase();
      return (
        stage === 'order_cancelled' ||
        type === 'cancellation' ||
        stage.includes('cancel')
      );
    });

    const meta = parseEventMeta(cancelEvent?.meta);
    const actor = String(cancelEvent?.actor_type ?? '').toLowerCase();
    const cancelledBy =
      meta.cancelled_by === 'vendor' || meta.cancelled_by === 'customer'
        ? String(meta.cancelled_by)
        : actor === 'vendor' || actor === 'customer'
          ? actor
          : null;

    const reason =
      meta.reason != null && String(meta.reason).trim()
        ? String(meta.reason).trim()
        : cancelEvent?.notes != null && String(cancelEvent.notes).trim()
          ? String(cancelEvent.notes).trim()
          : null;

    let message;
    if (cancelledBy === 'customer') {
      message =
        auth.activeRole === 'customer'
          ? 'You cancelled this order. No further actions are available.'
          : 'The buyer cancelled this order. No further actions are available.';
    } else if (cancelledBy === 'vendor') {
      message =
        auth.activeRole === 'vendor'
          ? 'You cancelled this order. No further actions are available.'
          : 'The vendor cancelled this order. No further actions are available.';
    } else {
      message =
        'This order has been cancelled. No further actions are available.';
    }

    return { cancelledBy, message, reason };
  }, [auth.activeRole, isOrderCancelled, orderInfo?.order_events]);

  const showCancelledModal = useCallback(() => {
    setCancelledModalOpen(true);
  }, []);

  const blockIfCancelled = useCallback(() => {
    if (!isOrderCancelled) return false;
    showCancelledModal();
    return true;
  }, [isOrderCancelled, showCancelledModal]);

  const openActions = useCallback(() => {
    if (blockIfCancelled()) return;
    setActionsOpen(true);
  }, [blockIfCancelled]);
  const closeActions = useCallback(() => setActionsOpen(false), []);

  const orderNumber = useMemo(() => {
    const n = order?.orderId ?? order?.order_id ?? '';
    return String(n).replace(/^ORD-/i, '');
  }, [order]);

  const pickupStationAddress = useMemo(() => {
    const events = Array.isArray(orderInfo?.order_events) ? orderInfo.order_events : [];
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const meta = parseEventMeta(events[i]?.meta);
      const addr = String(meta.pickup_station_address ?? '').trim();
      if (addr) return addr;
    }
    return '';
  }, [orderInfo?.order_events]);

  const isPickupOrder = useMemo(
    () => isOrderPickupFulfillment({
      shippingAddress: orderInfo?.order?.shipping_address,
      shippingMethod: orderInfo?.order?.shipping_method,
      shippingFee: orderInfo?.order?.shipping_fee,
      orderEvents: orderInfo?.order_events,
      fulfillment: orderInfo?.order?.buyer_fulfillment,
    }),
    [
      orderInfo?.order?.shipping_address,
      orderInfo?.order?.shipping_method,
      orderInfo?.order?.shipping_fee,
      orderInfo?.order?.buyer_fulfillment,
      orderInfo?.order_events,
    ],
  );

  /**
   * Accept/Reject is only for cart orders where shipping was not priced yet.
   * Paid chat invoices already include shipping (pickup ₦0 or ship-to-address fee) — skip acceptance.
   */
  const isPrepaidInvoiceOrder = useMemo(() => {
    const events = Array.isArray(orderInfo?.order_events) ? orderInfo.order_events : [];
    const paid = events.find((row) => String(row?.stage ?? '').toLowerCase() === 'payment_received');
    const meta = parseEventMeta(paid?.meta);
    return String(meta.shipping_fee_status ?? '').toLowerCase() === 'set';
  }, [orderInfo?.order_events]);

  const needsVendorAcceptance = useMemo(() => {
    const status = String(orderInfo?.order?.fulfillment_status ?? '').toLowerCase();
    if (status !== 'payment_received') return false;
    if (isPrepaidInvoiceOrder) return false;
    const events = Array.isArray(orderInfo?.order_events) ? orderInfo.order_events : [];
    return events.length <= 1;
  }, [orderInfo?.order?.fulfillment_status, orderInfo?.order_events, isPrepaidInvoiceOrder]);

  useEffect(() => {
    if (!orderInfo) return;
    setStatusKey(orderInfo?.order?.fulfillment_status);
  }, [orderInfo]);

  useEffect(() => {
    if (orderIdParam == null || orderIdParam === '') return;

    const loadedId =
      orderInfo?.order?.id ??
      orderInfo?.order?.order_id ??
      null;
    const sameOrderLoaded =
      loadedId != null && String(loadedId) === String(orderIdParam);

    if (!sameOrderLoaded) {
      dispatch(set_orderInfo(null));
    }

    if (auth.activeRole === 'customer') {
      (async () => {
        await connectChatSocket();
        fetchBuyerOrder(orderIdParam)
          .then(({ order: detail }) => {
            dispatch(set_orderInfo(detail));
          })
          .catch(err => console.log(err));
      })();
    } else {
      (async () => {
        await connectChatSocket();
        let { id: userId } = await getStoredUser();
        let shop = await fetchOwnerShops(userId);
        let sid = shop[0].id;
        fetchShopOrderDetail(sid, orderIdParam, userId)
          .then(({ order: detail }) => {
            dispatch(set_orderInfo(detail));
          })
          .catch(err => console.log(err));
      })();
    }
  }, [orderIdParam, auth.activeRole, dispatch]);

  const rawPaymentStatus = String(
    orderInfo?.order?.payment_status ??
    order?.payment_status ??
    order?.paymentStatus ??
    '',
  )
    .trim()
    .toLowerCase();
  const payKey =
    rawPaymentStatus === 'unpaid' || rawPaymentStatus === 'pending'
      ? 'unpaid'
      : rawPaymentStatus === 'refunded'
        ? 'refunded'
        : rawPaymentStatus === 'cancelled' || rawPaymentStatus === 'canceled'
          ? 'cancelled'
          : rawPaymentStatus === 'success' || rawPaymentStatus === 'paid'
            ? 'paid'
            : 'unpaid';
  const payTheme = PAY_THEME[payKey] ?? PAY_THEME.unpaid;
  const orderLoaded = Boolean(orderInfo?.order);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerBackVisible: false,
      headerLeft: () => (
        <Pressable
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          onPress={() => {
            if (navigation.canGoBack()) {
              navigation.goBack();
              return;
            }
            navigation.navigate('Activities');
          }}
          style={({ pressed }) => [
            styles.headerBackButton,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Icon name="chevron-back" size={24} color={COLOR.TEXT} />
        </Pressable>
      ),
      headerTitle: () => (
        <View
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontWeight: 700, fontSize: 18 }}>
            Order #{orderNumber}
          </Text>
          {orderLoaded ? <StatusPill theme={payTheme} /> : null}
        </View>
      ),
      headerRight: () => (
        <Pressable
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          onPress={openActions}
          style={({ pressed }) => [
            styles.headerEllipsis,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="More order actions"
        >
          <Icon name="ellipsis-horizontal" size={22} color={COLOR.TEXT} />
        </Pressable>
      ),
    });
  }, [navigation, orderNumber, openActions, payTheme, orderLoaded]);
  const statusTheme =
    STATUS_THEME[orderInfo?.order?.fulfillment_status] ?? 'Not Available';
  const isNaira = order && 'valueRupees' in order;
  const fmt = useCallback(
    n => {
      if (typeof n === 'string') return n;
      if (!Number.isFinite(Number(n))) return '—';
      if (isNaira) return formatNaira(Number(n));
      return `₦${Number(n).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    },
    [isNaira],
  );

  const escrowInfo = useMemo(() => {
    const raw = orderInfo?.order?.escrow_status;
    const key = String(raw ?? 'held')
      .trim()
      .toLowerCase();
    let theme;
    if (key === 'held' || key === 'released' || key === 'refunded') {
      theme = ESCROW_STATUS_THEME[key];
    } else {
      theme = {
        ...ESCROW_STATUS_THEME.held,
        label:
          raw != null && String(raw).trim()
            ? String(raw).trim().replace(/_/g, ' ')
            : '—',
        caption: 'Escrow status for this order.',
      };
    }
    const amountLabel =
      key === 'released'
        ? 'Amount released'
        : key === 'refunded'
          ? 'Amount refunded'
          : key === 'held'
            ? 'Amount held'
            : 'Escrow amount';
    const rawTotal = auth.activeRole === 'vendor'
      ? orderInfo?.order?.amount_paid
      : (orderInfo?.order?.total_paid ?? orderInfo?.order?.amount_paid);
    const num = Number(rawTotal);
    const valueText = Number.isFinite(num) ? fmt(num) : '—';
    return { theme, amountLabel, amountValue: valueText };
  }, [
    fmt,
    orderInfo?.order?.escrow_status,
    auth.activeRole,
    orderInfo?.order?.total_paid,
    orderInfo?.order?.amount_paid,
  ]);

  /** Vendor: delivery address from order + user. Customer: shop premises from {@link orderInfo.shop.location}. */
  const displayShipping = useMemo(() => {
    if (auth.activeRole === 'vendor') {
      const raw =
        orderInfo?.order?.shipping_address ??
        orderInfo?.payment_info?.metadata?.shipping_address ??
        '';
      let parsed = parseShippingAddress(raw);
      const loc = orderInfo?.user?.location || orderInfo?.customer?.location;
      if (loc && typeof loc === 'object') {
        parsed = {
          ...parsed,
          city: parsed.city || pickStr(loc, ['city']),
          state: parsed.state || pickStr(loc, ['state']),
          zip:
            parsed.zip ||
            pickStr(loc, ['zipcode', 'zip', 'postalCode', 'postcode']),
          country: parsed.country || pickStr(loc, ['country', 'countryName']),
        };
      }
      if (
        !parsed.street &&
        !parsed.street2 &&
        parsed.text &&
        parsed.text !== '—'
      ) {
        return { ...parsed, street: parsed.text };
      }
      return parsed;
    }

    if (auth.activeRole !== 'customer') {
      return emptyAddress();
    }

    /** @type {unknown} */
    let locRaw = orderInfo?.shop?.location;
    if (typeof locRaw === 'string') {
      const s = locRaw.trim();
      if (!s) {
        locRaw = null;
      } else if (s.startsWith('{')) {
        try {
          const parsed = JSON.parse(s);
          locRaw = parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
          locRaw = null;
        }
      } else {
        locRaw = { address: s };
      }
    }

    const loc =
      locRaw && typeof locRaw === 'object'
        ? /** @type {Record<string, unknown>} */ (locRaw)
        : null;
    if (!loc) {
      return emptyAddress();
    }
    const street = pickStr(loc, ['address', 'street', 'line1', 'addressLine1']);
    const street2 = pickStr(loc, [
      'address2',
      'street2',
      'line2',
      'addressLine2',
    ]);
    const city = pickStr(loc, ['city', 'town', 'locality']);
    const state = pickStr(loc, ['state', 'region', 'province', 'stateName']);
    const zip = pickStr(loc, ['zipcode', 'zip', 'postalCode', 'postcode']);
    const country = pickStr(loc, ['country', 'countryName']);
    const cityStateZip = [city, state, zip].filter(Boolean).join(', ');
    const lines = [street, street2, cityStateZip, country].filter(Boolean);
    const text = lines.length > 0 ? lines.join('\n') : '—';
    return {
      ...emptyAddress(),
      street,
      street2,
      city,
      state,
      zip,
      country,
      text,
    };
  }, [orderInfo, auth.activeRole]);

  const counterpartEmail = useMemo(() => {
    if (auth.activeRole === 'vendor') {
      const u = orderInfo?.user;
      if (u && typeof u === 'object') {
        const e = pickStr(/** @type {Record<string, unknown>} */(u), [
          'email',
        ]);
        if (e) return e;
      }
      const pe = orderInfo?.payment_info?.customer_email;
      if (pe != null && String(pe).trim()) return String(pe).trim();
      return '';
    }
    if (auth.activeRole === 'customer') {
      const s = orderInfo?.shop;
      if (s && typeof s === 'object') {
        const so = /** @type {Record<string, unknown>} */ (s);
        const e1 = pickStr(so, ['contactemail', 'contactEmail', 'email']);
        if (e1) return e1;
        const owner = so.owner;
        if (owner && typeof owner === 'object') {
          const e2 = pickStr(/** @type {Record<string, unknown>} */(owner), [
            'email',
          ]);
          if (e2) return e2;
        }
      }
      return '';
    }
    return '';
  }, [orderInfo, auth.activeRole]);


  const pickupPartyPhone = useMemo(() => {
    const statusReady = ['order_shipping', 'order_out_for_delivery', 'order_delivered'].includes(
      String(statusKey ?? '').toLowerCase(),
    );
    const showPickupPhone =
      Boolean(orderInfo?.order?.reveal_pickup_phone)
      || (isPickupOrder && statusReady);
    if (!showPickupPhone) return '';
    const isVendor = auth.activeRole === 'vendor';
    return String(
      isVendor
        ? (orderInfo?.customer?.phone || orderInfo?.user?.phone || '')
        : (
          orderInfo?.shop?.contactphone
          || orderInfo?.shop?.contactPhone
          || orderInfo?.shop?.owner?.phone
          || ''
        ),
    ).trim();
  }, [
    auth.activeRole,
    isPickupOrder,
    orderInfo?.customer?.phone,
    orderInfo?.order?.reveal_pickup_phone,
    orderInfo?.shop?.contactPhone,
    orderInfo?.shop?.contactphone,
    orderInfo?.shop?.owner?.phone,
    orderInfo?.user?.phone,
    statusKey,
  ]);

  const onMail = () => {
    if (blockIfCancelled()) return;
    if (payKey !== 'paid') {
      Alert.alert(
        'Chat unavailable',
        'A chat room is allowed only after payment.',
      );
      return;
    }
    if (!orderInfo?.room?.id) {
      Alert.alert(
        'Chat unavailable',
        'The chat room for this order is not ready yet. Try again in a moment.',
      );
      return;
    }
    const fromChatRoomId = String(route.params?.fromChatRoomId ?? '');
    if (fromChatRoomId && fromChatRoomId === String(orderInfo.room.id) && navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('Inbox', {
      chat: { roomId: orderInfo.room.id, name: '' }
    });
  };

  const onCallPickupParty = useCallback(() => {
    const dialPhone = phoneDigits(pickupPartyPhone);
    if (!dialPhone) {
      Alert.alert('Phone unavailable', 'No phone number is available for this contact yet.');
      return;
    }
    Linking.openURL(`tel:${dialPhone}`).catch(() => {
      Alert.alert('Could not open dialer', 'Try calling this number manually.');
    });
  }, [pickupPartyPhone]);

  const onDownloadInvoice = () => {
    if (blockIfCancelled()) return;
    Alert.alert(
      'Download invoice',
      'Invoice will be generated and downloaded.',
    );
  };

  const onRefund = () => {
    if (blockIfCancelled()) return;
    Alert.alert('Refund order', `Refund order #${orderNumber}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Refund', style: 'destructive', onPress: () => { } },
    ]);
  };

  const onCancelDelivery = useCallback(async () => {
    if (!statusKey) return;
    if (statusKey === 'order_completed') {
      Alert.alert(
        'Cannot cancel a completed order',
        'Funds have already been released. This order can no longer be cancelled.',
      );
      return;
    }
    if (statusKey === 'order_delivered') {
      Alert.alert(
        'Cannot cancel order after delivery',
        'This order has already been delivered. If there is an issue with the item, please raise a dispute instead.',
        [
          {
            text: 'Close',
            style: 'cancel',
          },
          !orderInfo?.dispute && {
            text: 'Raise Dispute',
            onPress: () => {
              navigation.navigate('Open-dispute', {
                orderId: order?.id ?? orderIdParam,
              });
            },
          },
        ],
      );
      return;
    }
    if (blockIfCancelled()) return;
    if (!orderInfo?.order) return;

    if (auth.activeRole === 'customer') {
      const u = await getStoredUser();
      const owners = await fetchShopOwner(orderInfo.order.shop_id);
      const vendorId = owners[0]?.id;
      if (vendorId == null) {
        Alert.alert(
          'Cannot cancel',
          'Unable to load the vendor for this order. Try again later.',
        );
        return;
      }

      const totalPaid = Number(
        orderInfo.order.total_paid ?? orderInfo.order.amount_paid ?? 0,
      );
      const paymentStatus = String(orderInfo.order.payment_status ?? '').trim().toLowerCase();
      const unpaid = paymentStatus === 'unpaid' || paymentStatus === 'pending' || paymentStatus === '';
      const postShipment = !unpaid && (orderInfo.order_events?.length ?? 0) > 3;
      const restockingFee = unpaid ? 0 : Number(orderInfo.order.shipping_fee || 0);

      navigation.navigate('Order-action', {
        action: 'cancellation',
        data: {
          order_id: orderInfo.order.id,
          event_type: 'cancellation',
          stage: 'order_cancelled',
          actor_type: 'customer',
          actor_id: u.id,
          outcome: 'success',
          notes: '',
          recipient: vendorId,
          unpaid,
          post_shipment: postShipment,
          order_total: totalPaid,
          restocking_fee: restockingFee,
        },
      });
    } else {
      const u = await getStoredUser();

      navigation.navigate('Order-action', {
        action: 'cancellation',
        data: {
          order_id: orderInfo.order.id,
          event_type: 'cancellation',
          stage: 'order_cancelled',
          actor_type: 'vendor',
          actor_id: u.id,
          outcome: 'success',
          notes: '',
          recipient: orderInfo.order.customer_id,
        },
      });
    }
  }, [
    auth.activeRole,
    blockIfCancelled,
    navigation,
    order?.id,
    orderIdParam,
    orderInfo,
    statusKey,
  ]);

  const onOpenDispute = useCallback(async () => {
    if (orderInfo?.dispute) {
      const [vendor] = await fetchShopOwner(orderInfo.shop.id);
      console.log('vendor:', vendor);
      dispatch(
        set_disputeInfo({
          ...orderInfo.dispute,
          order: orderInfo.order,
          vendor,
          customer: orderInfo.customer,
          order_event: orderInfo.order_event,
          order_items: orderInfo.order_items,
        }),
      );
      // Alert.alert(JSON.stringify(orderInfo.dispute));
      navigation.navigate('Dispute-detail', {
        dispute: orderInfo.dispute,
        disputeId: orderInfo.dispute.id,
      });
      return;
    }
    if (blockIfCancelled()) return;
    if (auth.activeRole === 'customer') {
      const canRaise =
        statusKey === 'order_delivered' || statusKey === 'order_confirmed';
      if (!canRaise) {
        Alert.alert(
          'Cannot open dispute at this stage',
          'You can raise a dispute after the vendor marks the order delivered, and until you release funds.',
          [{ text: 'OK' }],
        );
      } else {
        const oid =
          orderInfo?.order?.id ??
          orderInfo?.order?.order_id ??
          order?.orderId ??
          order?.order_id;
        navigation.navigate('Open-dispute', { orderId: oid });
      }
    } else {
      if (statusKey !== 'order_delivered') {
        Alert.alert(
          'Cannot open dispute at this stage',
          'To dispute this order, the buyer must confirm he/she received the order from   you (vendor) first',
          [{ text: 'OK' }],
        );
      } else if (statusKey === 'order_delivered') {
        Alert.alert(
          'Buyer dispute',
          'Disputes are opened by the buyer from their account after delivery is confirmed.',
          [{ text: 'OK' }],
        );
      }
    }
  }, [
    auth.activeRole,
    blockIfCancelled,
    navigation,
    order,
    orderInfo,
    statusKey,
  ]);

  const onUpdateStatus = async () => {
    if (blockIfCancelled()) return;
    if (!orderInfo?.order) return;
    if (statusKey === 'order_disputed') {
      const [vendor] = await fetchShopOwner(orderInfo.shop.id);
      console.log('vendor:', vendor);
      dispatch(
        set_disputeInfo({
          ...orderInfo.dispute,
          order: orderInfo.order,
          vendor,
          customer: orderInfo.customer,
          order_event: orderInfo.order_event,
          order_items: orderInfo.order_items,
        }),
      );
      // Alert.alert(JSON.stringify(orderInfo.dispute));
      navigation.navigate('Dispute-detail', {
        dispute: orderInfo.dispute,
        disputeId: orderInfo.dispute.id,
      });
      return;
    }
    const u = await getStoredUser();
    const base = {
      order_id: orderInfo.order.id,
      actor_type: 'vendor',
      actor_id: u.id,
      outcome: 'pending',
      notes: '',
      recipient:
        auth.activeRole === 'vendor'
          ? orderInfo?.order?.customer_id
          : orderInfo?.shop?.ownerid,
      meta: {},
    };

    if (auth.activeRole === 'vendor') {
      const pickupMeta = {
        shipping_address: orderInfo?.order?.shipping_address,
        shipping_method: orderInfo?.order?.shipping_method,
        shipping_fee: orderInfo?.order?.shipping_fee,
        order_events: orderInfo?.order_events,
        is_pickup: isPickupOrder,
        fulfillment: isPickupOrder ? 'pickup' : 'delivery',
        shop_id: orderInfo?.order?.shop_id || orderInfo?.shop?.id,
      };
      if (statusKey === 'order_accepted') {
        navigation.navigate('Order-action', {
          action: 'processing',
          data: {
            ...base,
            ...pickupMeta,
            event_type: 'processing',
            stage: 'order_processing',
          },
        });
        return;
      }

      if (statusKey === 'order_processing') {
        navigation.navigate('Order-action', {
          action: 'shipping',
          data: {
            ...base,
            ...pickupMeta,
            event_type: isPickupOrder ? 'delivery' : 'shipping',
            stage: isPickupOrder ? 'order_out_for_delivery' : 'order_shipping',
            invoice_delivery_time: orderInfo?.order?.estimated_delivery_date || orderInfo?.order?.shipping_method,
          },
        });
        return;
      }

      if (statusKey === 'order_shipping') {
        // Pickup no longer uses shipping; legacy pickup rows still advance to ready/out.
        if (isPickupOrder) {
          navigation.navigate('Order-action', {
            action: 'delivered',
            data: {
              ...base,
              ...pickupMeta,
              event_type: 'delivered',
              stage: 'order_delivered',
            },
          });
          return;
        }
        navigation.navigate('Order-action', {
          action: 'out_for_delivery',
          data: {
            ...base,
            ...pickupMeta,
            event_type: 'delivery',
            stage: 'order_out_for_delivery',
            shipping_method: orderInfo?.order?.shipping_method,
            tracking_number: orderInfo?.order?.tracking_number,
          },
        });
        return;
      }

      if (statusKey === 'order_out_for_delivery') {
        navigation.navigate('Order-action', {
          action: 'delivered',
          data: {
            ...base,
            ...pickupMeta,
            event_type: 'delivered',
            stage: 'order_delivered',
          },
        });
      }
    } else {
      if (statusKey === 'order_delivered') {
        navigation.navigate('Order-action', {
          action: 'confirmation',
          data: {
            ...base,
            recipient: orderInfo?.shop?.ownerid,
            actor_type: 'customer',
            event_type: 'confirmation',
            stage: 'order_confirmed',
          },
        });
        return;
      }
    }
  };

  const canEditShipping =
    auth.activeRole === 'vendor' &&
    !isPickupOrder &&
    VENDOR_EDITABLE_SHIPPING_STATUSES.has(String(statusKey ?? '').toLowerCase()) &&
    !isOrderCancelled;

  const openEditShipping = useCallback(() => {
    if (isPickupOrder) return;
    const o = orderInfo?.order;
    setEditShippingMethod(o?.shipping_method ?? null);
    setEditEstimatedDelivery(o?.estimated_delivery_date ?? null);
    setEditLogisticProvider(String(o?.logistic_provider ?? '').trim());
    setEditTrackingPhone(phoneDigits(o?.tracking_number).slice(0, 11));
    setEditShippingOpen(true);
    (async () => {
      const u = await getStoredUser();
      setVendorPhone(String(u?.phone ?? u?.phone_number ?? '').trim());
      const shopId = o?.shop_id ?? orderInfo?.shop?.id;
      if (!shopId || !u?.id) return;
      try {
        const shop = await fetchShopDetails(shopId, u.id);
        setShopContactPhone(String(shop.contactphone ?? shop.contactPhone ?? '').trim());
      } catch {
        /* still validate against the vendor profile phone */
      }
    })();
  }, [orderInfo, isPickupOrder]);

  const saveEditShipping = useCallback(async () => {
    if (isPickupOrder) return;
    if (editShippingMethod == null || editShippingMethod === '') {
      Alert.alert('Shipping method', 'Select how this order is being sent.');
      return;
    }
    if (shippingUsesTrackingId(editShippingMethod)) {
      if (!editLogisticProvider.trim()) {
        Alert.alert('Logistics provider required', 'Enter the company or service handling this shipment.');
        return;
      }
      if (!isValidTrackingPhone(editTrackingPhone)) {
        Alert.alert('Logistics phone required', 'Enter an 11-digit phone number starting with 0.');
        return;
      }
      if (phonesMatch(editTrackingPhone, vendorPhone) || phonesMatch(editTrackingPhone, shopContactPhone)) {
        Alert.alert(
          'Use a logistics number',
          'This cannot be your own phone number or your shop contact number.',
        );
        return;
      }
    }
    if (editEstimatedDelivery == null || editEstimatedDelivery === '') {
      Alert.alert('Delivery window', 'Select when the customer should expect delivery.');
      return;
    }
    setEditShippingSaving(true);
    try {
      const u = await getStoredUser();
      const response = await emitSocketAck('order_shipping_updated', {
        order_id: orderInfo?.order?.id,
        actor_type: 'vendor',
        actor_id: u.id,
        meta: {
          shipping_method: editShippingMethod,
          shipping_method_label: optionLabel(SHIPPING_METHOD_OPTIONS, editShippingMethod),
          estimated_delivery: editEstimatedDelivery,
          estimated_delivery_label: optionLabel(FULFILLMENT_TIMEFRAME_OPTIONS, editEstimatedDelivery),
          logistic_provider: shippingUsesTrackingId(editShippingMethod)
            ? editLogisticProvider.trim() || null
            : null,
          tracking_id: shippingUsesTrackingId(editShippingMethod)
            ? editTrackingPhone.trim() || null
            : null,
        },
      });
      if (!response.success) {
        Alert.alert(
          'Could not update shipping',
          response?.message || response?.error || 'Try again.',
        );
        return;
      }
      if (response.result) dispatch(set_orderInfo(response.result));
      setEditShippingOpen(false);
    } finally {
      setEditShippingSaving(false);
    }
  }, [
    isPickupOrder,
    editShippingMethod,
    editLogisticProvider,
    editTrackingPhone,
    editEstimatedDelivery,
    vendorPhone,
    shopContactPhone,
    orderInfo?.order?.id,
    dispatch,
  ]);

  const payOrderFromWallet = useCallback((orderId) => {
    const reference = `wallet_order_${orderId}_${Date.now()}`;
    setConfirmingPayment(true);
    void payAcceptedOrder(orderId, reference)
      .then((body) => {
        if (body?.order) dispatch(set_orderInfo(body.order));
        setConfirmingPayment(false);
        Alert.alert('Payment successful', 'The seller can now start processing your order.');
      })
      .catch((err) => {
        setConfirmingPayment(false);
        const msg = err instanceof Error ? err.message : 'We could not complete this payment.';
        Alert.alert('Payment', msg);
      });
  }, [dispatch]);

  const ORDER_ACTIONS = [
    {
      key: 'Message',
      label:
        auth.activeRole === 'vendor' ? 'Message customer' : 'Message vendor',
      icon: 'mail-outline',
      onPress: () => {
        closeActions();
        onMail();
      },
    },
    ...(canEditShipping
      ? [
          {
            key: 'edit-shipping',
            label: 'Edit shipping',
            icon: 'create-outline',
            onPress: () => {
              closeActions();
              openEditShipping();
            },
          },
        ]
      : []),
    // {
    //   key: 'status',
    //   label: 'Update status',
    //   icon: 'refresh-outline',
    //   onPress: () => {
    //     closeActions();
    //     onUpdateStatus();
    //   },
    // },
    // {
    //   key: 'invoice',
    //   label: 'Download invoice',
    //   icon: 'download-outline',
    //   onPress: () => {
    //     closeActions();
    //     onDownloadInvoice();
    //   },
    // },
    // {
    //   key: 'refund',
    //   label: 'Refund order',
    //   icon: 'return-up-back-outline',
    //   onPress: () => {
    //     closeActions();
    //     onRefund();
    //   },
    //   destructive: true,
    // },
    ...(auth.activeRole === 'vendor' &&
      orderInfo?.order_events?.length > 1 &&
      !isOrderCancelled &&
      statusKey !== 'order_completed'
      ? [
        {
          key: 'cancel-order',
          label: 'Cancel order',
          icon: 'close-circle-outline',
          onPress: () => {
            closeActions();
            onCancelDelivery();
          },
          destructive: true,
        },
      ]
      : []),
  ];

  if (orderInfo === null) {
    return (
      <>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ActivityIndicator color={'#0D8A4A'} size={'large'} />
        </View>
      </>
    );
  }

  const actionBtn = () => {
    // return (
    //   (auth.activeRole === 'vendor')
    //     ? statusKey === 'order_accepted'
    //       ? 'Start Processing Order'
    //       : statusKey === 'order_processing'
    //       ? 'Start Shipping Order'
    //       : statusKey === 'order_shipping'
    //       ? 'Notify Buyer For Pickup'
    //       : statusKey === 'order_out_for_delivery'
    //       ? 'Confirm Buyer Has Received The Order'
    //       : statusKey === 'order_confirmed' ? 'Your payout will be processed within 48 hours.'
    //       : "Awaiting Buyer's Confirmation"
    //     :
    //   (auth.activeRole === 'customer')
    //   ? 'Confirm delivery' : ''
    // );

    let message;
    if (auth.activeRole === 'vendor') {
      switch (statusKey) {
        case 'order_accepted':
          message = awaitingBuyerPayment
            ? 'Waiting for buyer to make payment.'
            : 'Start processing';
          break;
        case 'order_processing':
          message = isPickupOrder ? 'Mark ready for pickup' : 'Start shipping';
          break;
        case 'order_shipping':
          message = isPickupOrder ? 'Confirm customer collected' : 'Ready for pickup';
          break;
        case 'order_out_for_delivery':
          message = isPickupOrder ? 'Confirm customer collected' : 'Confirm delivery';
          break;
        case 'order_confirmed':
          message = 'Payment pending';
          break;
        case 'order_completed':
          message = 'Completed';
          break;
        case 'order_cancelled':
          message = 'Order cancelled';
          break;
        case 'order_rejected':
          message = 'Order rejected';
          break;
        case 'order_delivered':
          message = 'Awaiting review';
          break;
        default:
          message = 'Awaiting review';
      }
    } else {
      switch (statusKey) {
        case 'unpaid':
          message = 'Awaiting vendor"s shipping fee';
          break;
        case 'order_accepted':
          message = awaitingBuyerPayment ? 'Make payment now!' : 'Processing order';
          break;
        case 'order_processing':
          message = isPickupOrder ? 'Vendor is preparing your order' : 'Shipping in progress';
          break;
        case 'order_shipping':
          message = isPickupOrder ? 'Ready for pickup' : 'Order shipped';
          break;
        case 'order_out_for_delivery':
          message = isPickupOrder ? 'Available for pickup' : 'Out for delivery';
          break;
        case 'order_confirmed':
          message = releasingFunds ? 'Releasing funds…' : 'Release Funds To Complete Order';
          break;
        case 'order_completed':
          message = 'Completed';
          break;
        case 'order_cancelled':
          message = 'Order cancelled';
          break;
        case 'order_rejected':
          message = 'Order rejected';
          break;
        default:
          message = 'Confirm delivery';
      }
    }

    return message;
  };

  const onReleaseFunds = () => {
    if (releasingFunds) return;
    const orderId = orderInfo?.order?.id;
    if (orderId == null) return;
    Alert.alert(
      'Release funds?',
      'The vendor will receive payment for this order and it will be marked as completed. Only do this if you are happy with your order.',
      [
        { text: 'Not yet', style: 'cancel' },
        {
          text: 'Release funds',
          onPress: () => {
            setReleasingFunds(true);
            emitSocketAck('order_release_funds', { order_id: orderId })
              .then((res) => {
                if (!res?.success) {
                  Alert.alert('Could not release funds', res?.message || 'Please try again.');
                  return;
                }
                Alert.alert('Order completed', 'Funds were released to the vendor.');
              })
              .catch((err) => {
                Alert.alert('Could not release funds', err instanceof Error ? err.message : String(err));
              })
              .finally(() => setReleasingFunds(false));
          },
        },
      ],
    );
  };

  const onMakePayment = () => {
    const total = Number(orderInfo?.order?.total_paid ?? 0);
    const orderId = orderInfo?.order?.id;
    if (!Number.isFinite(total) || total <= 0 || orderId == null) {
      Alert.alert('Payment unavailable', 'This order does not have an amount to pay.');
      return;
    }
    if (confirmingPayment) return;
    setConfirmingPayment(true);
    void fetchWallet()
      .then((row) => {
        const kobo = Number(row?.balance_kobo);
        const balance = Number.isFinite(kobo) ? kobo / 100 : 0;
        if (balance + 0.5 < total) {
          setConfirmingPayment(false);
          const shortfall = Math.max(0, total - balance);
          navigation.navigate('Checkout-wallet-topup', {
            payOrderId: orderId,
            orderTotal: total,
            walletBalance: balance,
            transferAmount: shortfall > 0 && shortfall < 100 ? 100 : shortfall,
          });
          return;
        }
        setConfirmingPayment(false);
        Alert.alert(
          'Pay from wallet?',
          `Pay ${formatNaira(total)} from your DeeDyte wallet for this order?`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Pay now',
              onPress: () => payOrderFromWallet(orderId),
            },
          ],
        );
      })
      .catch((err) => {
        setConfirmingPayment(false);
        const msg = err instanceof Error ? err.message : 'Could not load your wallet.';
        Alert.alert('Wallet', msg);
      });
  };

  onMakePaymentRef.current = onMakePayment;

  return (
    <View style={[styles.root, { paddingTop: 0 }]}>
      <Modal visible={confirmingPayment} transparent animationType="fade" onRequestClose={() => { }}>
        <View style={styles.paymentOverlay}>
          <ActivityIndicator size="large" color="#FFFFFF" />
          <Text style={styles.paymentOverlayText}>Processing payment…</Text>
        </View>
      </Modal>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 110 + Math.max(insets.bottom, 16) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.summaryHero}>
          <View style={styles.summaryHeroTop}>
            <View style={styles.summaryHeroCol}>
              <Text style={styles.summaryHeroCaption}>Order Reference</Text>
              <Text style={styles.summaryHeroValue} numberOfLines={1}>
                #{String(orderInfo?.order?.id ?? '').slice(0, 8)}
              </Text>
            </View>
            <View style={[styles.summaryHeroCol, styles.summaryHeroColEnd]}>
              <Text style={styles.summaryHeroCaption}>Total</Text>
              <Text style={styles.summaryHeroValue}>
                {fmt(
                  Math.max(
                    0,
                    (Array.isArray(orderInfo?.order_items)
                      ? orderInfo.order_items.reduce((acc, curr) => acc + Number(curr.total_price || 0), 0)
                      : 0)
                    - (auth.activeRole === 'vendor'
                      ? 0
                      : Math.max(0, Number(orderInfo?.order?.discount_amount) || 0))
                    + (['unpaid', 'payment_received', ''].includes(String(orderInfo?.order?.fulfillment_status ?? ''))
                      && !(Number(orderInfo?.order?.shipping_fee) > 0)
                      ? 0
                      : Math.max(
                        0,
                        Number(orderInfo?.order?.shipping_fee || 0)
                          - (auth.activeRole === 'vendor'
                            ? 0
                            : Math.max(0, Number(orderInfo?.order?.shipping_subsidy) || 0)),
                      ))
                    + (auth.activeRole === 'vendor' ? 0 : (escrowCharge || 0)),
                  ),
                )}
              </Text>
            </View>
          </View>
          <View style={styles.summaryHeroDate}>
            <Icon name="calendar-outline" size={14} color="#9CA3AF" />
            <Text style={[styles.summaryHeroDateText, styles.summaryHeroDateGrow]}>
              {(() => {
                const date = new Date(orderInfo?.order?.created_at);
                if (Number.isNaN(date.getTime())) return '—';
                const day = date.toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                });
                const time = date.toLocaleTimeString('en-US', {
                  hour: 'numeric',
                  minute: '2-digit',
                });
                return `${day} • ${time}`;
              })()}
            </Text>
            <View style={styles.summaryHeroActions}>
              {pickupPartyPhone ? (
                <Pressable
                  onPress={onCallPickupParty}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={styles.summaryHeroChat}
                  accessibilityRole="button"
                  accessibilityLabel={auth.activeRole === 'vendor' ? 'Call customer' : 'Call shop'}
                >
                  <Icon name="call-outline" size={20} color={COLOR.BRAND_COLOR} />
                </Pressable>
              ) : null}
              <Pressable
                onPress={onMail}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.summaryHeroChat}
                accessibilityRole="button"
                accessibilityLabel={auth.activeRole === 'vendor' ? 'Message customer' : 'Message shop'}
              >
                <Icon name="chatbubble-ellipses-outline" size={22} color={COLOR.BRAND_COLOR} />
                <MessageIconBadge count={unreadMessages} />
              </Pressable>
            </View>
          </View>
          <View
            style={[
              styles.summaryHeroStatus,
              { backgroundColor: statusTheme?.bg ?? '#EEF2FF' },
            ]}
          >
            <Icon name="cube" size={16} color={statusTheme?.dot ?? COLOR.BRAND_COLOR} />
            <Text style={[styles.summaryHeroStatusText, { color: statusTheme?.text ?? '#111' }]}>
              {statusTheme?.label ?? 'Processing'}
            </Text>
          </View>
          <View style={styles.summaryTurnTip}>
            <Icon name="information-circle-outline" size={16} color={COLOR.BRAND_COLOR} />
            <Text style={styles.summaryTurnTipText}>
              {orderTurnHint(
                auth.activeRole,
                statusKey,
                awaitingBuyerPayment,
                orderInfo?.order_events?.length ?? 0,
                needsVendorAcceptance,
              )}
            </Text>
          </View>
        </View>

        <OrderProgress statusKey={statusKey} isPickup={isPickupOrder} />

        <View style={styles.deliveryCard}>
          <View style={styles.deliveryAddressRow}>
            <View style={styles.deliveryPin}>
              <Icon name="location" size={18} color={COLOR.BRAND_COLOR} />
            </View>
            <View style={styles.deliveryAddressBody}>
              <Text style={styles.deliveryAddressTitle}>
                {isPickupOrder ? 'Pickup Location' : 'Delivery Address'}
              </Text>
              <Text style={styles.deliveryAddressText}>
                {formatShippingAddress(orderInfo?.order?.shipping_address)}
              </Text>
            </View>
          </View>
          <View style={styles.deliveryMeta}>
            <SummaryRow
              icon="cube-outline"
              label={isPickupOrder ? 'Fulfillment' : 'Shipping Method'}
              value={String(
                isPickupOrder
                  ? 'Customer pickup'
                  : (orderInfo?.order?.shipping_method?.split('_').join(' ') ||
                    'Awaiting shipment'),
              )}
            />
            <SummaryRow
              icon="calendar-outline"
              label={isPickupOrder ? 'Ready window' : 'Estimated Delivery'}
              value={String(
                optionLabel(FULFILLMENT_TIMEFRAME_OPTIONS, orderInfo?.order?.estimated_delivery_date) ||
                orderInfo?.order?.estimated_delivery_date?.split('_').join(' ') ||
                'Not available',
              )}
              last={isPickupOrder || !pickupStationAddress}
            />
            {isPickupOrder ? null : (
            <SummaryRow
              icon="pricetag-outline"
              label="Courier contact / logistics contact"
              value={String(orderInfo?.order?.tracking_number || 'Awaiting shipment')}
              last={!pickupStationAddress}
            />
            )}
            {!isPickupOrder && pickupStationAddress ? (
              <SummaryRow
                icon="business-outline"
                label="Pickup station"
                value={pickupStationAddress}
                last
              />
            ) : null}
          </View>
        </View>

        {orderInfo?.order_events?.length > 1 && (
          <View style={styles.card}>
            {payKey === 'paid' ? (
              <>
                <SectionLabel>Escrow summary</SectionLabel>
                <View style={styles.escrowStatusRow}>
                  <Text style={styles.escrowStatusLabel}>Escrow status</Text>
                  <StatusPill theme={escrowInfo.theme} />
                </View>
                <View style={styles.escrowAmountRow}>
                  <Text style={styles.escrowAmountLabel}>
                    {escrowInfo.amountLabel}
                  </Text>
                  <Text style={styles.escrowAmountValue}>
                    {escrowInfo.amountValue}
                  </Text>
                </View>
                <Text style={styles.escrowCaption}>{escrowInfo.theme.caption}</Text>
              </>
            ) : null}
            {isOrderCancelled ? (
              <View style={styles.cancelledBanner}>
                <Icon name="close-circle-outline" size={20} color="#C62828" />
                <Text style={styles.cancelledBannerText}>
                  {cancellationDetails?.message ??
                    'This order has been cancelled.'}
                </Text>
              </View>
            ) : null}
            {!isOrderCancelled &&
              statusKey !== 'order_completed' &&
              statusKey !== 'order_rejected' ? (
              <View style={styles.escrowActions}>
                {statusKey !== 'order_disputed' &&
                statusKey !== 'order_confirmed' ? (
                  <Pressable
                    onPress={onCancelDelivery}
                    style={({ pressed }) => [
                      styles.escrowBtn,
                      styles.escrowBtnCancel,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel delivery"
                  >
                    <Text style={styles.escrowBtnCancelText}>Cancel order</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={onOpenDispute}
                  style={({ pressed }) => [
                    styles.escrowBtn,
                    orderInfo?.dispute ? styles.escrowBtnSecondary : styles.escrowBtnRaise,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={orderInfo?.dispute ? 'View dispute' : 'Raise dispute'}
                >
                  <Text
                    style={
                      orderInfo?.dispute
                        ? styles.escrowBtnSecondaryText
                        : styles.escrowBtnRaiseText
                    }
                  >
                    {orderInfo?.dispute ? 'View dispute' : 'Raise dispute'}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )}


        {/* <SectionLabel>Items</SectionLabel> */}
        <View style={styles.card}>
          {Array.isArray(orderInfo?.order_items) &&
            orderInfo.order_items.map((it, i) => (
              <View
                key={String(it.id ?? i)}
                style={[
                  styles.itemRow,
                  i === orderInfo.order_items.length - 1 && styles.itemRowLast,
                ]}
              >
                <View style={styles.itemThumb}>
                  {it.product.thumbnail_url ? (
                    <ProductCardMedia uri={String(it.product.thumbnail_url)} style={styles.itemImg} />
                  ) : (
                    <Icon
                      name="phone-portrait-outline"
                      size={26}
                      color="#5C5C66"
                    />
                  )}
                </View>
                <View style={styles.itemBody}>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {String(it?.product?.name ?? '—')}
                  </Text>
                  {/* {it.variant ? (
                  <Text style={styles.itemVariant} numberOfLines={1}>
                    {String(it.product.specifications.variants.map(item => item))}
                  </Text>
                ) : null} */}
                </View>
                <View style={styles.itemRight}>
                  <View style={styles.qtyChip}>
                    <Text style={styles.qtyChipLabel}>Quantity</Text>
                    <Text style={styles.qtyChipValue}>
                      {Number(it.units ?? 1)}
                    </Text>
                  </View>
                  <Text style={styles.itemPrice}>
                    {fmt(Number(it.unit_price ?? 0) * Number(it.qty ?? 1))}
                  </Text>
                </View>
              </View>
            ))}
        </View>

        <View style={styles.card}>
          <SectionLabel>Payment</SectionLabel>
          {(() => {
            const subtotal = Array.isArray(orderInfo?.order_items)
              ? orderInfo.order_items.reduce(
                (acc, curr) => acc + Number(curr.total_price || 0),
                0,
              )
              : 0;
            const isVendor = auth.activeRole === 'vendor';
            const status = String(orderInfo?.order?.fulfillment_status ?? '');
            const shippingPending = (status === '' || status === 'unpaid' || status === 'payment_received')
              && !(Number(orderInfo?.order?.shipping_fee) > 0);
            const showEscrowFee = !isVendor;
            const escrowFee = showEscrowFee ? (escrowCharge || 0) : 0;
            const shipping = shippingPending ? 0 : Number(orderInfo?.order?.shipping_fee || 0);
            const discount = Math.max(0, Number(orderInfo?.order?.discount_amount) || 0);
            const shippingSubsidy = isVendor
              ? 0
              : Math.max(0, Number(orderInfo?.order?.shipping_subsidy) || 0);
            const customerShipping = Math.max(0, shipping - shippingSubsidy);
            const promoLabel = String(orderInfo?.order?.promo_name ?? '').trim();
            const totalBefore = subtotal + escrowFee + shipping;
            const total = Math.max(0, totalBefore - discount - shippingSubsidy);
            const goods = Number(orderInfo?.order?.amount_paid ?? subtotal) || 0;
            const appCharge = isVendor ? Math.round(goods * APP_COMMISSION_RATE * 100) / 100 : 0;
            const vendorReceiveBase = Math.max(0, subtotal + shipping - appCharge);
            return (
              <>
                <MoneyRow
                  label="Subtotal"
                  value={fmt(
                    !isVendor && discount > 0 ? Math.max(0, subtotal - discount) : subtotal,
                  )}
                  slashFrom={!isVendor && discount > 0 ? subtotal : 0}
                  muted
                />
                {showEscrowFee ? (
                  <MoneyRow label="Escrow Fee" value={fmt(escrowCharge)} muted />
                ) : null}
                {!isVendor && discount > 0 ? (
                  <MoneyRow
                    label={promoLabel ? `Discount (${promoLabel})` : 'Discount'}
                    value={`-${fmt(discount)}`}
                    muted
                  />
                ) : null}
                <MoneyRow
                  label="Shipping Cost"
                  value={
                    shippingPending
                      ? 'Pending'
                      : isVendor
                        ? fmt(shipping)
                        : shippingSubsidy > 0 && customerShipping <= 0
                          ? 'Free'
                          : fmt(customerShipping)
                  }
                  slashFrom={!isVendor && !shippingPending && shippingSubsidy > 0 ? shipping : 0}
                  muted
                />
                {/* <MoneyRow label="Tax" value={fmt(0)} muted /> */}
                <View style={styles.moneyDivider} />
                <MoneyRow
                  label="Total"
                  value={fmt(isVendor ? subtotal + shipping : total)}
                  slashFrom={
                    !isVendor && (discount > 0 || shippingSubsidy > 0) ? totalBefore : 0
                  }
                  bold
                />
                {isVendor ? (
                  <>
                    <MoneyRow
                      label={`App Charge (${APP_COMMISSION_RATE * 100}% of order amount)`}
                      value={`-${fmt(appCharge)}`}
                      muted
                    />
                    <MoneyRow
                      label="You Receive"
                      value={shippingPending ? `${fmt(vendorReceiveBase)} + shipping` : fmt(vendorReceiveBase)}
                      bold
                    />
                  </>
                ) : null}
              </>
            );
          })()}
        </View>

        {(() => {
          const isVendor = auth.activeRole === 'vendor';
          const customerName = `${orderInfo?.user?.fname || orderInfo?.customer?.fname || ''} ${orderInfo?.user?.lname || orderInfo?.customer?.lname || ''}`.trim();
          const partyName = isVendor
            ? (customerName || 'Customer')
            : String(orderInfo?.shop?.name ?? 'Shop');
          const partyMeta = isVendor
            ? ''
            : ([displayShipping.city, displayShipping.state, displayShipping.country].filter(Boolean).join(', ') || 'Shop location unavailable');
          const partyPhone = pickupPartyPhone;
          return (
            <View style={styles.shopCard}>
              <View style={styles.shopCardHead}>
                <View style={styles.shopCardHeadIcon}>
                  <Icon
                    name={isVendor ? 'person-outline' : 'storefront-outline'}
                    size={18}
                    color={COLOR.BRAND_COLOR}
                  />
                </View>
                <View>
                  <Text style={styles.shopCardTitle}>{isVendor ? 'Customer' : 'Shop'}</Text>
                </View>
              </View>
              <View style={styles.shopCardBody}>
                <View style={styles.shopAvatar}>
                  <Text style={styles.shopAvatarText}>{initialsOf(partyName)}</Text>
                </View>
                <View style={styles.shopCardIdentity}>
                  <Text style={styles.shopCardName} numberOfLines={1}>{partyName.toUpperCase()}</Text>
                  {partyMeta ? <Text style={styles.shopCardMeta} numberOfLines={2}>{partyMeta}</Text> : null}
                  {partyPhone ? (
                    <Text style={styles.shopCardPhone} numberOfLines={1}>
                      {partyPhone}
                    </Text>
                  ) : null}
                </View>
              </View>
              {partyPhone ? (
                <Pressable
                  onPress={onCallPickupParty}
                  style={({ pressed }) => [styles.shopCallBtn, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${partyName}`}
                >
                  <Icon name="call-outline" size={18} color={COLOR.BRAND_COLOR} />
                  <Text style={styles.shopCallText}>Call {isVendor ? 'customer' : 'shop'}</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={onMail}
                style={({ pressed }) => [styles.shopMessageBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Message ${partyName}`}
              >
                <Icon name="chatbubble-ellipses-outline" size={18} color="#FFFFFF" />
                <Text style={styles.shopMessageText}>Message {partyName}</Text>
                {unreadMessages ? <MessageIconBadge count={unreadMessages} /> : null}
              </Pressable>
            </View>
          );
        })()}
      </ScrollView>

      <View
        style={[
          styles.actionBar,
          { paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        {!isOrderCancelled &&
          needsVendorAcceptance &&
          auth.activeRole === 'vendor' && (
            <>
              <Pressable
                // onPress={onRefund}
                onPress={e => {
                  if (blockIfCancelled()) return;
                  const u = getStoredUser();
                  navigation.navigate('Order-action', {
                    action: 'acceptance',
                    data: {
                      order_id: orderInfo.order.id,
                      shop_id: orderInfo.order.shop_id || orderInfo.shop?.id,
                      item_count: (Array.isArray(orderInfo?.order_items) ? orderInfo.order_items : []).reduce(
                        (sum, item) => sum + (Number(item.units ?? item.unit ?? 1) || 0),
                        0,
                      ),
                      shipping_address: orderInfo.order.shipping_address,
                      shipping_method: orderInfo.order.shipping_method,
                      shipping_fee: orderInfo.order.shipping_fee,
                      order_events: orderInfo.order_events,
                      is_pickup: isPickupOrder,
                      fulfillment: isPickupOrder ? 'pickup' : 'delivery',
                      event_type: 'acceptance',
                      stage: 'order_accepted',
                      actor_type: 'vendor',
                      actor_id: u.id,
                      outcome: 'success',
                      notes: '',
                      recipient: orderInfo.order.customer_id,
                      meta: {},
                    },
                  });
                }}
                style={({ pressed }) => [
                  styles.btnAccept,
                  pressed && styles.btnAcceptPressed,
                ]}
              >
                <Text style={styles.btnAcceptText}>Accept</Text>
              </Pressable>

              <Pressable
                // onPress={onResendInvoice}
                onPress={e => {
                  if (blockIfCancelled()) return;
                  const u = getStoredUser();
                  navigation.navigate('Order-action', {
                    action: 'acceptance',
                    data: {
                      order_id: orderInfo.order.id,
                      event_type: 'acceptance',
                      stage: 'order_rejected',
                      actor_type: 'vendor',
                      actor_id: u.id,
                      outcome: 'failure',
                      notes: '',
                      recipient: orderInfo.order.customer_id,
                      meta: {},
                    },
                  });
                }}
                style={({ pressed }) => [
                  styles.btnReject,
                  pressed && styles.btnRejectPressed,
                ]}
              >
                <Text style={styles.btnRejectText}>Reject</Text>
              </Pressable>
            </>
          )}
        {!needsVendorAcceptance &&
          orderInfo?.order_events?.length >= 1 &&
          (statusKey !== 'order_delivered' &&
            statusKey !== 'order_disputed' &&
            auth.activeRole === 'customer' ? (
            ''
          ) : (
            <Pressable
              onPress={() => {
                if (awaitingBuyerPayment) {
                  Alert.alert('Waiting for buyer to make payment.');
                  return;
                }
                if (blockIfCancelled()) return;
                // Terminal / waiting statuses — explain instead of navigating.
                if (
                  auth.activeRole === 'vendor' &&
                  (statusKey === 'order_delivered' ||
                    statusKey === 'order_confirmed' ||
                    statusKey === 'order_completed' ||
                    statusKey === 'order_cancelled' ||
                    statusKey === 'order_rejected')
                ) {
                  setStatusInfoOpen(true);
                  return;
                }
                if (
                  auth.activeRole === 'customer' &&
                  (statusKey === 'order_confirmed' ||
                    statusKey === 'order_cancelled' ||
                    statusKey === 'order_rejected')
                ) {
                  setStatusInfoOpen(true);
                  return;
                }
                onUpdateStatus();
              }}
              style={({ pressed }) => [
                styles.btnPrimary,
                pressed && !awaitingBuyerPayment && styles.btnPrimaryPressed,
                awaitingBuyerPayment && styles.btnPrimaryDisabled,
                {
                  backgroundColor: STATUS_THEME[statusKey]?.dot,
                },
                statusKey === 'order_completed' && styles.btnStatusTall,
              ]}
            >
              <Text style={styles.btnPrimaryText} numberOfLines={1}>
                {statusKey === 'order_disputed'
                  ? 'View dispute'
                  : actionBtn()}
              </Text>
            </Pressable>
          ))}

        {auth.activeRole === 'customer' &&
          statusKey !== 'order_delivered' &&
          statusKey !== 'order_disputed' ? (
          <Pressable
            onPress={e => {
              if (blockIfCancelled()) return;
              if (statusKey === 'unpaid') {
                Alert.alert(
                  'Awaiting shipping fee',
                  'This order is awaiting the vendor to set the shipping fee.',
                );
                return;
              }
              if (awaitingBuyerPayment) {
                onMakePayment();
                return;
              }
              if (statusKey === 'order_confirmed') {
                onReleaseFunds();
                return;
              }
              setStatusInfoOpen(true);
            }}
            style={({ pressed }) => [
              styles.btnPrimary,
              pressed && styles.btnPrimaryPressed,
              {
                backgroundColor: STATUS_THEME[statusKey]?.dot,
              },
              (statusKey === 'order_confirmed' ||
                statusKey === 'order_completed') &&
                styles.btnStatusTall,
              releasingFunds && styles.btnPrimaryDisabled,
            ]}
            disabled={releasingFunds}
          >
            <Text
              style={styles.btnPrimaryText}
              numberOfLines={1}
            >
              {statusKey === 'payment_received'
                ? 'Awaiting approval'
                : actionBtn()}
            </Text>
            {statusKey === 'order_confirmed' && !releasingFunds ? (
              <Text style={styles.releaseCountdown} numberOfLines={1}>
                {releaseCountdownLabel(releaseAtMs, nowMs)}
              </Text>
            ) : null}
          </Pressable>
        ) : (
          ''
        )}
      </View>

      <Modal
        visible={actionsOpen}
        transparent
        animationType="slide"
        onRequestClose={closeActions}
      >
        <View style={styles.sheetRoot}>
          <Pressable style={styles.sheetDismiss} onPress={closeActions} />
          <View
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Order actions</Text>
            {ORDER_ACTIONS.map(action => (
              <Pressable
                key={action.key}
                onPress={() => {
                  if (blockIfCancelled()) return;
                  action.onPress();
                }}
                style={({ pressed }) => [
                  styles.sheetRow,
                  pressed && styles.sheetRowPressed,
                ]}
              >
                <Icon
                  name={action.icon}
                  size={22}
                  color={action.destructive ? '#C62828' : COLOR.TEXT}
                  style={styles.sheetRowIcon}
                />
                <Text
                  style={[
                    styles.sheetRowText,
                    action.destructive && styles.sheetRowTextDestructive,
                  ]}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={closeActions}
              style={({ pressed }) => [
                styles.sheetCloseRow,
                pressed && styles.sheetRowPressed,
              ]}
            >
              <Text style={styles.sheetCloseText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={editShippingOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !editShippingSaving && setEditShippingOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.sheetDismiss}
            onPress={() => !editShippingSaving && setEditShippingOpen(false)}
          />
          <View
            style={[
              styles.sheet,
              styles.editShippingSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Edit shipping</Text>
            <Text style={styles.editShippingHint}>
              Update how this order is moving. Shipping fee cannot be changed here.
            </Text>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.editShippingLabel}>Shipping method</Text>
              <Dropdown
                style={styles.editShippingDropdown}
                data={SHIPPING_METHOD_OPTIONS}
                labelField="label"
                valueField="value"
                placeholder="Select shipping method"
                value={editShippingMethod}
                maxHeight={280}
                onChange={(item) => {
                  setEditShippingMethod(item.value);
                  if (!shippingUsesTrackingId(item.value)) {
                    setEditLogisticProvider('');
                    setEditTrackingPhone('');
                  }
                }}
              />
              {shippingUsesTrackingId(editShippingMethod) ? (
                <>
                  <Text style={styles.editShippingLabel}>Logistics provider</Text>
                  <TextInput
                    style={styles.editShippingInput}
                    placeholder="Enter logistics provider"
                    value={editLogisticProvider}
                    onChangeText={setEditLogisticProvider}
                    autoCapitalize="words"
                  />
                  <Text style={styles.editShippingLabel}>
                    {`Courier contact / logistics contact (${optionLabel(SHIPPING_METHOD_OPTIONS, editShippingMethod) || 'shipping method'} phone number)`}
                  </Text>
                  <TextInput
                    style={styles.editShippingInput}
                    placeholder="08012345678"
                    value={editTrackingPhone}
                    onChangeText={(text) => setEditTrackingPhone(phoneDigits(text).slice(0, 11))}
                    keyboardType="phone-pad"
                    maxLength={11}
                  />
                </>
              ) : null}
              <Text style={styles.editShippingLabel}>Expected delivery window</Text>
              <Dropdown
                style={styles.editShippingDropdown}
                data={FULFILLMENT_TIMEFRAME_OPTIONS}
                labelField="label"
                valueField="value"
                placeholder="Select timeframe"
                value={editEstimatedDelivery}
                maxHeight={280}
                onChange={(item) => setEditEstimatedDelivery(item.value)}
              />
            </ScrollView>
            <View style={styles.editShippingActions}>
              <Pressable
                onPress={() => !editShippingSaving && setEditShippingOpen(false)}
                style={({ pressed }) => [styles.btnReject, pressed && styles.btnRejectPressed]}
              >
                <Text style={styles.btnRejectText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={saveEditShipping}
                disabled={editShippingSaving}
                style={({ pressed }) => [
                  styles.btnAccept,
                  pressed && styles.btnAcceptPressed,
                  editShippingSaving && styles.btnPrimaryDisabled,
                ]}
              >
                {editShippingSaving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.btnAcceptText}>Save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={cancelledModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelledModalOpen(false)}
      >
        <View style={styles.cancelledModalRoot}>
          <Pressable
            style={styles.sheetDismiss}
            onPress={() => setCancelledModalOpen(false)}
          />
          <View style={styles.cancelledModalCard}>
            <Icon name="close-circle-outline" size={44} color="#C62828" />
            <Text style={styles.cancelledModalTitle}>Order cancelled</Text>
            <Text style={styles.cancelledModalBody}>
              {cancellationDetails?.message ??
                'This order has been cancelled. No further actions are available.'}
            </Text>
            {cancellationDetails?.reason ? (
              <Text style={styles.cancelledModalReason}>
                Reason: {cancellationDetails.reason}
              </Text>
            ) : null}
            <Pressable
              onPress={() => setCancelledModalOpen(false)}
              style={({ pressed }) => [
                styles.cancelledModalBtn,
                pressed && styles.btnPrimaryPressed,
              ]}
            >
              <Text style={styles.cancelledModalBtnText}>OK</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={statusInfoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setStatusInfoOpen(false)}
      >
        <View style={styles.cancelledModalRoot}>
          <Pressable
            style={styles.sheetDismiss}
            onPress={() => setStatusInfoOpen(false)}
          />
          <View style={styles.cancelledModalCard}>
            <Icon
              name="information-circle-outline"
              size={44}
              color={STATUS_THEME[statusKey]?.dot ?? COLOR.BRAND_COLOR}
            />
            <Text style={styles.cancelledModalTitle}>
              {STATUS_THEME[statusKey]?.label ?? 'Order status'}
            </Text>
            <Text style={styles.cancelledModalBody}>
              {statusKey === 'payment_received'
                ? (needsVendorAcceptance
                  ? 'Payment was received. Accept or reject this order before fulfillment can begin.'
                  : 'Payment was received on a priced invoice. No accept/reject step is required — continue processing.')
                : statusKey === 'order_delivered' && auth.activeRole === 'vendor'
                  ? 'This order has been delivered. Waiting for the customer to confirm they received it. Escrow will release funds after confirmation.'
                  : statusKey === 'order_confirmed'
                    ? auth.activeRole === 'vendor'
                      ? 'The customer confirmed delivery. Your payout is being processed and should arrive within 24 hours.'
                      : 'You confirmed delivery. Escrow will release the funds to the vendor shortly.'
                    : `${actionBtn()}. No action is available for you at this step — the current status is "${STATUS_THEME[statusKey]?.label ?? statusKey}".`}
            </Text>
            <Pressable
              onPress={() => setStatusInfoOpen(false)}
              style={({ pressed }) => [
                styles.cancelledModalBtn,
                pressed && styles.btnPrimaryPressed,
                {
                  backgroundColor:
                    STATUS_THEME[statusKey]?.dot ?? COLOR.BRAND_COLOR,
                },
              ]}
            >
              <Text style={styles.cancelledModalBtnText}>OK</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const sectionShadow = Platform.select({
  ios: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 3 },
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLOR.NEUTRAL,
  },
  paymentOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  paymentOverlayText: {
    marginTop: 16,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLOR.DARK,
    letterSpacing: -0.4,
  },
  headerDate: {
    fontSize: 13,
    color: COLOR.MUTED,
    paddingHorizontal: 16,
    marginTop: 4,
    marginBottom: 12,
  },
  headerDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E2E2E6',
    marginHorizontal: 0,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLOR.NEUTRAL,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E2E2E6',
  },
  pressed: {
    opacity: 0.85,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 8,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: COLOR.DARK,
    marginTop: 16,
    marginBottom: 10,
  },
  sectionHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 16,
    marginBottom: 10,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR.BRAND_COLOR,
  },
  linkArrow: {
    transform: [{ rotate: '45deg' }],
  },
  summaryHero: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    padding: 16,
    marginBottom: 8,
    ...sectionShadow,
  },
  summaryHeroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryHeroCol: { flex: 1 },
  summaryHeroColEnd: { alignItems: 'flex-end' },
  summaryHeroCaption: {
    fontSize: 12,
    color: '#9CA3AF',
    marginBottom: 4,
  },
  summaryHeroValue: {
    fontSize: 22,
    fontWeight: '800',
    color: COLOR.BRAND_COLOR,
  },
  summaryHeroDate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
  },
  summaryHeroDateText: {
    fontSize: 13,
    color: '#6B7280',
  },
  summaryHeroDateGrow: { flex: 1 },
  summaryHeroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryHeroChat: {
    width: 36,
    height: 36,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    position: 'relative',
  },
  summaryHeroStatus: {
    marginTop: 16,
    borderRadius: 7,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  deliveryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    padding: 14,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E8E8EC',
    ...sectionShadow,
  },
  deliveryAddressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  deliveryPin: {
    width: 36,
    height: 36,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F6F1',
  },
  deliveryAddressBody: { flex: 1 },
  deliveryAddressTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111111',
  },
  deliveryAddressText: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 20,
    color: '#4B5563',
  },
  shopCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    padding: 14,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E8E8EC',
    ...sectionShadow,
  },
  shopCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  shopCardHeadIcon: {
    width: 36,
    height: 36,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F6F1',
  },
  shopCardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111111',
  },
  shopCardSubtitle: {
    marginTop: 2,
    fontSize: 12,
    color: '#6B7280',
  },
  shopCardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F7F8FA',
    borderRadius: 7,
    padding: 12,
  },
  shopAvatar: {
    width: 44,
    height: 44,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F6F1',
  },
  shopAvatarText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLOR.BRAND_COLOR,
  },
  shopCardIdentity: { flex: 1 },
  shopCardName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111111',
  },
  shopCardMeta: {
    marginTop: 2,
    fontSize: 13,
    color: '#6B7280',
  },
  shopCardPhone: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: '700',
    color: COLOR.BRAND_COLOR,
  },
  shopCallBtn: {
    marginTop: 12,
    minHeight: 46,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: COLOR.BRAND_COLOR,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shopCallText: {
    color: COLOR.BRAND_COLOR,
    fontSize: 15,
    fontWeight: '700',
  },
  shopMessageBtn: {
    marginTop: 12,
    minHeight: 46,
    borderRadius: 7,
    backgroundColor: COLOR.BRAND_COLOR,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shopMessageText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  deliveryMeta: {
    marginTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E8E8EC',
  },
  summaryTurnTip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 10,
  },
  summaryTurnTipText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: '#374151',
  },
  summaryHeroStatusText: {
    fontSize: 15,
    fontWeight: '700',
  },
  card: {
    backgroundColor: COLOR.NEUTRAL,
    borderRadius: 7,
    paddingVertical: 5,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E8E8EC',
    marginBottom: 8,
    ...sectionShadow,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  pillDot: {
    width: 6,
    height: 6,
    borderRadius: 7,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    // borderBottomWidth: StyleSheet.hairlineWidth,
    // borderBottomColor: COLOR.HAIR,
  },
  summaryRowLast: {
    borderBottomWidth: 0,
  },
  summaryIcon: {
    width: 22,
    marginRight: 8,
  },
  summaryLabel: {
    fontSize: 11,
    color: COLOR.TEXT,
    marginRight: 12,
  },
  summaryValue: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-end',
  },
  summaryRowMultiline: {
    alignItems: 'flex-start',
  },
  summaryValueText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLOR.DARK,
    textAlign: 'right',
    textTransform: 'capitalize',
  },
  summaryValueMultiline: {
    lineHeight: 16,
  },
  escrowStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    // borderBottomWidth: StyleSheet.hairlineWidth,
    // borderBottomColor: COLOR.HAIR,
  },
  escrowAmountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 12,
    paddingBottom: 2,
  },
  escrowAmountLabel: {
    fontSize: 13,
    color: COLOR.MUTED,
    fontWeight: '600',
  },
  escrowAmountValue: {
    fontSize: 15,
    fontWeight: '700',
    color: COLOR.DARK,
    flexShrink: 0,
  },
  escrowStatusLabel: {
    fontSize: 13,
    color: COLOR.TEXT,
    fontWeight: '600',
  },
  escrowCaption: {
    fontSize: 12,
    color: COLOR.MUTED,
    lineHeight: 17,
    marginTop: 6,
    marginBottom: 4,
  },
  escrowActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    marginBottom: 6,
  },
  escrowBtn: {
    flex: 1,
    height: 44,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  escrowBtnCancel: {
    borderColor: '#F2B8B5',
    backgroundColor: '#FFF8F7',
  },
  escrowBtnCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C62828',
  },
  escrowBtnSecondary: {
    borderColor: '#D6D6DC',
    backgroundColor: COLOR.NEUTRAL,
  },
  escrowBtnSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR.TEXT,
  },
  escrowBtnRaise: {
    borderColor: '#C62828',
    backgroundColor: '#C62828',
  },
  escrowBtnRaiseText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cancelledBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 12,
    marginBottom: 6,
    padding: 12,
    borderRadius: 7,
    backgroundColor: '#FFF8F7',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#F2B8B5',
  },
  cancelledBannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: '#9F1818',
    fontWeight: '500',
  },
  cancelledModalRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  cancelledModalCard: {
    backgroundColor: COLOR.NEUTRAL,
    borderRadius: 7,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  cancelledModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLOR.DARK,
    marginTop: 4,
  },
  cancelledModalBody: {
    fontSize: 14,
    lineHeight: 21,
    color: COLOR.MUTED,
    textAlign: 'center',
  },
  cancelledModalReason: {
    fontSize: 13,
    lineHeight: 19,
    color: COLOR.TEXT,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  cancelledModalBtn: {
    marginTop: 8,
    width: '100%',
    height: 48,
    borderRadius: 7,
    backgroundColor: COLOR.BRAND_COLOR,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelledModalBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLOR.NEUTRAL,
  },
  customerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
    marginBottom: 4,
    // borderBottomWidth: StyleSheet.hairlineWidth,
    // borderBottomColor: COLOR.HAIR,
  },
  customerTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 8,
  },
  headMessageBtn: {
    padding: 4,
    flexShrink: 0,
    position: 'relative',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 7,
    backgroundColor: '#EAEAEE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#5C5C66',
  },
  customerNameCol: {
    flex: 1,
    minWidth: 0,
  },
  customerName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLOR.DARK,
  },
  customerEmail: {
    fontSize: 12,
    color: COLOR.MUTED,
    marginTop: 2,
  },
  headIcon: {
    width: 32,
    height: 32,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headIconDot: {
    position: 'absolute',
    top: 6,
    right: 7,
    width: 7,
    height: 7,
    borderRadius: 7,
    backgroundColor: '#E5484D',
    borderWidth: 1,
    borderColor: COLOR.NEUTRAL,
  },
  kvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  kvRowAlignTop: {
    alignItems: 'flex-start',
  },
  kvLabel: {
    flex: 1,
    fontSize: 13,
    color: COLOR.MUTED,
  },
  kvValueWrap: {
    flex: 1.4,
    alignItems: 'flex-end',
  },
  kvValue: {
    flex: 1.4,
    fontSize: 13,
    fontWeight: '600',
    color: COLOR.TEXT,
    textAlign: 'right',
  },
  kvAddress: {
    lineHeight: 18,
  },
  progressSection: {
    marginTop: 0,
    paddingVertical: 4,
    marginBottom: 8,
  },
  progressTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
  },
  progressSubtitle: {
    marginTop: 4,
    marginBottom: 12,
    fontSize: 14,
    color: '#6B7280',
  },
  progressCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 0,
    marginBottom: 8,
    ...sectionShadow,
  },
  progressRow: {
    flexDirection: 'row',
  },
  progressRowGap: {
    marginBottom: 22,
  },
  progressItem: {
    width: '25%',
    alignItems: 'center',
    marginBottom: 14,
    position: 'relative',
  },
  progressSpacer: {
    width: '25%',
  },
  progressLine: {
    position: 'absolute',
    top: 26,
    left: '50%',
    right: '-50%',
    height: 3,
    backgroundColor: '#E5E7EB',
    zIndex: 0,
  },
  progressLineLeft: {
    position: 'absolute',
    top: 26,
    right: '50%',
    left: '-50%',
    height: 3,
    backgroundColor: '#E5E7EB',
    zIndex: 0,
  },
  progressLineOn: {
    backgroundColor: '#00926E',
  },
  progressDrop: {
    position: 'absolute',
    top: 76,
    left: '50%',
    marginLeft: -1.5,
    width: 3,
    height: 64,
    backgroundColor: '#E5E7EB',
    zIndex: 0,
  },
  progressIcon: {
    width: 54,
    height: 54,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E5E7EB',
    zIndex: 1,
  },
  progressIconDone: {
    backgroundColor: '#00926E',
  },
  progressIconActive: {
    backgroundColor: '#00926E',
    borderWidth: 3,
    borderColor: '#B7E4D6',
  },
  progressLabel: {
    marginTop: 8,
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF',
    textAlign: 'center',
  },
  progressLabelOn: {
    color: '#111111',
  },
  progressStopped: {
    marginTop: 8,
    fontSize: 13,
    color: '#6B7280',
  },
  shippingBlock: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR.HAIR,
  },
  shippingHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: COLOR.MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 6,
    marginBottom: 2,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    // borderBottomWidth: StyleSheet.hairlineWidth,
    // borderBottomColor: COLOR.HAIR,
  },
  itemRowLast: {
    borderBottomWidth: 0,
  },
  itemThumb: {
    width: 56,
    height: 56,
    borderRadius: 7,
    backgroundColor: '#F4F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  itemImg: {
    width: '100%',
    height: '100%',
  },
  itemBody: {
    flex: 1,
    minWidth: 0,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLOR.DARK,
  },
  itemVariant: {
    fontSize: 12,
    color: COLOR.MUTED,
    marginTop: 2,
  },
  itemRight: {
    alignItems: 'flex-end',
    gap: 8,
  },
  qtyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F4F4F6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
  },
  qtyChipLabel: {
    fontSize: 11,
    color: COLOR.MUTED,
    fontWeight: '600',
  },
  qtyChipValue: {
    fontSize: 12,
    fontWeight: '700',
    color: COLOR.DARK,
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: '700',
    color: COLOR.DARK,
  },
  moneyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
  },
  moneyLabel: {
    fontSize: 13,
    color: COLOR.TEXT,
  },
  moneyLabelMuted: {
    color: COLOR.MUTED,
  },
  moneyValue: {
    fontSize: 13,
    fontWeight: '600',
    color: COLOR.TEXT,
  },
  moneyValueBold: {
    fontSize: 15,
    fontWeight: '800',
    color: COLOR.DARK,
  },
  moneySlashWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
  },
  moneySlashPrice: {
    fontSize: 12,
    fontWeight: '600',
    color: '#9A9A9A',
    textDecorationLine: 'line-through',
  },
  moneyDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E2E2E6',
    marginVertical: 6,
  },
  tlRow: {
    flexDirection: 'row',
    minHeight: 56,
  },
  tlTrack: {
    width: 22,
    alignItems: 'center',
    marginRight: 10,
  },
  tlDot: {
    width: 22,
    height: 22,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  tlDotDone: {
    backgroundColor: '#0D8A4A',
  },
  tlDotPending: {
    backgroundColor: COLOR.NEUTRAL,
    borderWidth: 2,
    borderColor: '#D6D6DC',
  },
  tlLine: {
    width: 2,
    flex: 1,
    minHeight: 22,
    marginTop: 2,
    backgroundColor: '#E2E2E6',
  },
  tlLineDone: {
    backgroundColor: '#BFE6CD',
  },
  tlBody: {
    flex: 1,
    paddingBottom: 14,
  },
  tlHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tlTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLOR.DARK,
    flexShrink: 1,
  },
  tlTitleMuted: {
    color: COLOR.MUTED,
    fontWeight: '600',
  },
  tlDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tlDate: {
    fontSize: 12,
    color: COLOR.MUTED,
  },
  tlSubtitle: {
    fontSize: 12,
    color: COLOR.MUTED,
    marginTop: 4,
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
    backgroundColor: COLOR.NEUTRAL,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E2E6',
  },
  btnGhost: {
    flex: 1,
    height: 44,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLOR.NEUTRAL,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#D6D6DC',
  },
  btnGhostText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR.TEXT,
  },
  btnPrimary: {
    flex: 1.2,
    minHeight: 52,
    height: 52,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  btnStatusTall: {
    height: undefined,
    minHeight: 52,
    paddingVertical: 12,
  },
  btnReleaseFunds: {
    height: undefined,
    minHeight: 52,
    paddingVertical: 12,
  },
  releaseCountdown: {
    color: '#FFFFFF',
    fontSize: 11,
    opacity: 0.9,
    marginTop: 2,
  },
  btnPrimaryPressed: {
    backgroundColor: COLOR.BRAND_COLOR_LITE,
  },
  btnPrimaryDisabled: {
    opacity: 0.45,
  },
  btnPrimaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR.NEUTRAL,
    includeFontPadding: false,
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
    color: COLOR.NEUTRAL,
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
    color: COLOR.NEUTRAL,
  },
  editShippingSheet: {
    maxHeight: '88%',
  },
  editShippingHint: {
    fontSize: 13,
    color: '#667781',
    lineHeight: 18,
    marginBottom: 12,
  },
  editShippingLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR.TEXT,
    marginTop: 10,
    marginBottom: 6,
  },
  editShippingDropdown: {
    height: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E6E7EB',
    borderRadius: 7,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
  },
  editShippingInput: {
    height: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#E6E7EB',
    borderRadius: 7,
    paddingHorizontal: 12,
    fontSize: 15,
    color: COLOR.TEXT,
    backgroundColor: '#FFFFFF',
  },
  editShippingActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  sheetRoot: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheetDismiss: {
    flex: 1,
  },
  sheet: {
    backgroundColor: COLOR.NEUTRAL,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 7,
    backgroundColor: '#D6D6DC',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR.MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingHorizontal: 8,
    marginBottom: 6,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 7,
  },
  sheetRowPressed: {
    backgroundColor: '#F5F5F7',
  },
  sheetDot: {
    width: 10,
    height: 10,
    borderRadius: 7,
  },
  sheetRowText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: COLOR.TEXT,
  },
  sheetRowIcon: {
    width: 22,
    textAlign: 'center',
  },
  sheetRowTextDestructive: {
    color: '#C62828',
  },
  sheetCloseRow: {
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 4,
  },
  sheetCloseText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLOR.MUTED,
  },
  headerBackButton: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginLeft: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerEllipsis: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginRight: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
