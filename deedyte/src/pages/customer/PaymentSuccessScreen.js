import { useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { formatNaira } from '../../utils/formatNaira';
import { setLastOpenedChatRoomId } from '../../utils/lastOpenedChatRoom';
import { chatPreviewText } from '../../utils/chatPreview';

function normalizeAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, n);
}

/** @param {string} text */
function hueFromText(text) {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) % 360;
  return Math.abs(h);
}

/**
 * Maps API chat room row to the shape ChatRoom expects (same idea as ChatList mapRoomRow).
 * @param {Record<string, unknown>} room
 */
function roomRecordToChatItem(room) {
  const roomId = String(room.id ?? '').trim();
  const orderId = String(room.order_id ?? '').trim();
  const name = String(room.counterpart_name ?? room.counterpartName ?? '').trim() || 'Chat';
  return {
    id: roomId,
    roomId,
    orderId,
    name,
    avatarHue: hueFromText(roomId || name),
    unreadCount: 0,
    lastAtLabel: '',
    lastMessage: chatPreviewText(room.last_message) || 'No messages yet',
  };
}

/**
 * @param {{ navigation: import('@react-navigation/native').NavigationProp<Record<string, object | undefined>>; route: { params?: Record<string, unknown> } }} props
 */
export default function PaymentSuccessScreen({ navigation, route }) {
  const subtotal = normalizeAmount(route?.params?.subtotal);
  const shipping = normalizeAmount(route?.params?.shipping);
  const listedShipping = normalizeAmount(
    route?.params?.listedShipping ?? route?.params?.shipping,
  );
  const shippingSubsidy = normalizeAmount(route?.params?.shippingSubsidy);
  const discount = normalizeAmount(route?.params?.discount);
  const promoName = String(route?.params?.promoName || '').trim();
  const total = normalizeAmount(route?.params?.total || Math.max(0, subtotal + shipping - discount));
  const itemCount = Math.max(0, Number(route?.params?.itemCount) || 0);
  const reference = String(route?.params?.reference || '').trim();
  const presetRooms = Array.isArray(route?.params?.rooms) ? route.params.rooms : [];

  const confirmEntries = useMemo(() => {
    return presetRooms
      .map((row) => {
        if (!row || typeof row !== 'object') return null;
        const r = /** @type {Record<string, unknown>} */ (row);
        const room = r.room && typeof r.room === 'object' ? /** @type {Record<string, unknown>} */ (r.room) : null;
        if (!room || !String(room.id ?? '').trim()) return null;
        return {
          room,
          vendor_user_id: Number(r.vendor_user_id),
          existing: Boolean(r.existing),
        };
      })
      .filter((x) => x != null);
  }, [presetRooms]);

  const hasConfirmedChats = confirmEntries.length > 0;
  const multiShopCheckout = confirmEntries.length > 1;

  const paidLabel = useMemo(() => formatNaira(total), [total]);
  const parentTabNav = navigation.getParent();
  const chatRoomRoute = useMemo(() => {
    const routes = navigation.getState()?.routes ?? [];
    for (let i = routes.length - 1; i >= 0; i -= 1) {
      if (routes[i].name === 'chat-room' || routes[i].name === 'Inbox') return routes[i];
    }
    return null;
  }, [navigation]);
  const onBack = useCallback(() => {
    if (chatRoomRoute) {
      const routes = navigation.getState()?.routes ?? [];
      const depth = routes.length - 1 - routes.findIndex((r) => r.key === chatRoomRoute.key);
      if (depth > 0) navigation.pop(depth);
      return;
    }
    navigation.goBack();
  }, [chatRoomRoute, navigation]);
  const receiptText = useMemo(() => {
    const lines = [
      'DEEDYTE PAYMENT RECEIPT',
      '',
      `Status: Paid`,
      `Reference: ${reference || 'N/A'}`,
      `Items: ${itemCount}`,
      `Item price: ${formatNaira(subtotal)}`,
      discount > 0
        ? `Discount${promoName ? ` (${promoName})` : ''}: -${formatNaira(discount)}`
        : null,
      `Shipping: ${shipping > 0 ? formatNaira(shipping) : 'Free'}`,
      `Grand total: ${paidLabel}`,
      '',
      `Generated: ${new Date().toLocaleString()}`,
    ].filter(Boolean);
    return lines.join('\n');
  }, [reference, itemCount, subtotal, shipping, discount, promoName, paidLabel]);

  const onShareReceipt = async () => {
    try {
      await Share.share({
        title: 'Deedyte payment receipt',
        message: receiptText,
      });
    } catch (e) {
      Alert.alert('Share failed', e instanceof Error ? e.message : String(e));
    }
  };

  const onPrintReceipt = async () => {
    try {
      await Share.share({
        title: 'Print payment receipt',
        message: receiptText,
      });
      Alert.alert('Print receipt', 'Select the Print option from the share sheet.');
    } catch (e) {
      Alert.alert('Print unavailable', e instanceof Error ? e.message : String(e));
    }
  };

  const onContinueChat = async () => {
    if (!hasConfirmedChats) {
      Alert.alert(
        'Chat not ready',
        'We could not open your seller chat yet. Open Chats from the tab bar.',
        [{ text: 'OK' }],
      );
      return;
    }
    if (multiShopCheckout) {
      const highlightRoomIds = confirmEntries
        .map((e) => String(e.room?.id ?? '').trim())
        .filter(Boolean);
      /** Pin the last room from this checkout to the top (most recent thread for this payment). */
      const pinId = highlightRoomIds.length ? highlightRoomIds[highlightRoomIds.length - 1] : '';
      if (pinId) await setLastOpenedChatRoomId(pinId, 'customer');
      parentTabNav?.navigate('Chat', {
        screen: 'chat-list',
        params: {
          highlightRoomIds,
          highlightExpiresAt: Date.now() + 120000,
        },
      });
      return;
    }
    const chatItem = roomRecordToChatItem(confirmEntries[0].room);
    parentTabNav?.navigate('Chat', {
      screen: 'chat-room',
      params: { chat: chatItem },
    });
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.heroWrap}>
          <View style={styles.heroGlow}>
            <View style={styles.iconCircle}>
              <Icon name="checkmark-outline" size={44} color="#FFFFFF" />
            </View>
          </View>
        </View>

        <Text style={styles.title}>Payment Successful!</Text>
        <Text style={styles.subtitle}>Successfully paid {paidLabel}</Text>

        {hasConfirmedChats ? (
          <Text style={styles.readyHint}>
            {multiShopCheckout ? `Chats with ${confirmEntries.length} sellers are ready.` : 'Seller chat is ready.'}
          </Text>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Details</Text>
          <View style={styles.row}>
            <Text style={styles.label}>Items</Text>
            <Text style={styles.value}>{itemCount}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Item price</Text>
            {discount > 0 ? (
              <View style={styles.slashWrap}>
                <Text style={styles.value}>{formatNaira(Math.max(0, subtotal - discount))}</Text>
                <Text style={styles.slashPrice}>{formatNaira(subtotal)}</Text>
              </View>
            ) : (
              <Text style={styles.value}>{formatNaira(subtotal)}</Text>
            )}
          </View>
          {discount > 0 ? (
            <View style={styles.row}>
              <Text style={styles.label}>{promoName ? `Discount (${promoName})` : 'Discount'}</Text>
              <Text style={styles.value}>-{formatNaira(discount)}</Text>
            </View>
          ) : null}
          <View style={styles.row}>
            <Text style={styles.label}>Shipping</Text>
            {shippingSubsidy > 0 && listedShipping > 0 ? (
              <View style={styles.slashWrap}>
                <Text style={styles.value}>{shipping <= 0 ? 'Free' : formatNaira(shipping)}</Text>
                <Text style={styles.slashPrice}>{formatNaira(listedShipping)}</Text>
              </View>
            ) : (
              <Text style={styles.value}>{shipping > 0 ? formatNaira(shipping) : 'Free'}</Text>
            )}
          </View>
          <View style={[styles.row, styles.totalRow]}>
            <Text style={styles.totalLabel}>Grand total</Text>
            {discount > 0 || shippingSubsidy > 0 ? (
              <View style={styles.slashWrap}>
                <Text style={styles.totalValue}>{paidLabel}</Text>
                <Text style={styles.slashPrice}>{formatNaira(subtotal + listedShipping)}</Text>
              </View>
            ) : (
              <Text style={styles.totalValue}>{paidLabel}</Text>
            )}
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Status</Text>
            <View style={styles.paidPill}>
              <Text style={styles.paidPillText}>Paid</Text>
            </View>
          </View>
          {reference ? (
            <Text style={styles.referenceText} numberOfLines={2}>
              Ref: {reference}
            </Text>
          ) : null}
        </View>

        {/* <Pressable
          style={[
            styles.primaryBtn,
            (confirmLoading || Boolean(reference && !hasConfirmedChats && !confirmError)) && styles.primaryBtnDisabled,
          ]}
          onPress={() => onContinueChat()}
          accessibilityRole="button"
          disabled={confirmLoading || Boolean(reference && !hasConfirmedChats && !confirmError)}
        >
          {confirmLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryBtnText}>Continue to chat</Text>
          )}
        </Pressable> */}
        <Pressable
          style={styles.secondaryBtn}
          onPress={() => parentTabNav?.navigate('Activities')}
          accessibilityRole="button"
        >
          <Text style={styles.secondaryBtnText}>Continue to orders</Text>
        </Pressable>
        <View style={styles.utilityRow}>
          <Pressable style={styles.utilityBtn} onPress={() => void onPrintReceipt()} accessibilityRole="button">
            <Icon name="print-outline" size={18} color="#344054" />
            <Text style={styles.utilityBtnText}>Print receipt</Text>
          </Pressable>
          <Pressable style={styles.utilityBtn} onPress={() => void onShareReceipt()} accessibilityRole="button">
            <Icon name="share-social-outline" size={18} color="#344054" />
            <Text style={styles.utilityBtnText}>Share receipt</Text>
          </Pressable>
        </View>
        <Pressable style={styles.ghostBtn} onPress={onBack} accessibilityRole="button">
          <Text style={styles.ghostBtnText}>{chatRoomRoute ? 'Back to Chat Room' : 'Back To Cart'}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F7F7F8',
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 22,
    paddingBottom: 28,
  },
  heroWrap: {
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 14,
  },
  heroGlow: {
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: '#DDF7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: '#00926e',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    textAlign: 'center',
    fontSize: 33,
    fontWeight: '800',
    color: '#101828',
    marginBottom: 6,
  },
  subtitle: {
    textAlign: 'center',
    fontSize: 18,
    color: '#667085',
    marginBottom: 22,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#ECFDF3',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#ABEFC6',
  },
  statusBannerText: {
    flex: 1,
    fontSize: 14,
    color: '#067647',
    fontWeight: '600',
  },
  errorBanner: {
    marginBottom: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: '#FEF3F2',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 4,
  },
  errorBannerText: {
    fontSize: 13,
    color: '#B42318',
    marginTop: 4,
  },
  errorRetry: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B42318',
    textDecorationLine: 'underline',
  },
  readyHint: {
    textAlign: 'center',
    fontSize: 14,
    color: '#067647',
    fontWeight: '600',
    marginBottom: 12,
  },
  helperMuted: {
    fontSize: 12,
    color: '#667085',
    textAlign: 'center',
    marginBottom: 10,
    marginTop: -4,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#ECEDEE',
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 26,
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  label: {
    fontSize: 16,
    color: '#6B7280',
  },
  slashWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
  },
  slashPrice: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9A9A9A',
    textDecorationLine: 'line-through',
  },
  value: {
    fontSize: 18,
    fontWeight: '600',
    color: '#111827',
  },
  totalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
    marginTop: 4,
    paddingTop: 14,
  },
  totalLabel: {
    fontSize: 21,
    fontWeight: '800',
    color: '#111827',
  },
  totalValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
  },
  paidPill: {
    borderWidth: 1,
    borderColor: '#52C41A',
    backgroundColor: '#F6FFED',
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  paidPillText: {
    color: '#389E0D',
    fontSize: 14,
    fontWeight: '700',
  },
  referenceText: {
    marginTop: 10,
    color: '#667085',
    fontSize: 13,
  },
  primaryBtn: {
    backgroundColor: '#00926e',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    marginBottom: 10,
  },
  primaryBtnDisabled: {
    opacity: 0.65,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  secondaryBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#D0D5DD',
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    marginBottom: 8,
  },
  secondaryBtnText: {
    color: '#344054',
    fontSize: 17,
    fontWeight: '700',
  },
  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 8,
    gap: 10,
  },
  utilityBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#D0D5DD',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  utilityBtnText: {
    color: '#344054',
    fontSize: 14,
    fontWeight: '600',
  },
  ghostBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 42,
  },
  ghostBtnText: {
    color: '#667085',
    fontSize: 15,
    fontWeight: '600',
  },
});
