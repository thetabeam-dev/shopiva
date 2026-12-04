import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatNaira } from '../../utils/formatNaira';
import { ProductCardMedia } from '../../components/ProductCardMedia';
import {
  clearVendorOrder,
  getAllVendorOrders,
  lineTotal,
} from '../../utils/vendorOrderCart';

const BG = '#F8F8F8';
const TEAL = '#00926e';
const BORDER = '#E0E0E0';
const SUB = '#757575';
const DANGER = '#9e4039';

const PREVIEW_LIMIT = 8;

/**
 * @typedef {{
 *   key: string;
 *   uri: string;
 *   priceLabel: string;
 * }} VendorCartPreview
 */

/**
 * @typedef {{
 *   shopId: number;
 *   shopName: string;
 *   shopLogo: string;
 *   itemCount: number;
 *   subtotal: number;
 *   previews: VendorCartPreview[];
 *   lines: import('../../utils/vendorOrderCart').VendorOrderLine[];
 * }} VendorCartGroup
 */

/**
 * @param {import('../../utils/vendorOrderCart').VendorOrderLine} line
 * @returns {VendorCartPreview | null}
 */
function previewFromLine(line) {
  const uri = String(line?.image ?? '').trim();
  if (!uri) return null;
  const unit = Math.max(0, Number(line?.unitPrice) || 0);
  return {
    key: String(line?.cartItemId ?? line?.key ?? `${line?.productId}-${line?.inventoryId}`),
    uri,
    priceLabel: formatNaira(unit),
  };
}

/**
 * @param {import('../../utils/vendorOrderCart').VendorOrderLine[]} lines
 * @returns {VendorCartGroup[]}
 */
function groupByShop(lines) {
  /** @type {Map<number, VendorCartGroup>} */
  const map = new Map();
  for (const line of lines) {
    const shopId = Number(line?.shopId) || 0;
    if (!(shopId > 0)) continue;
    const existing = map.get(shopId);
    const preview = previewFromLine(line);
    if (existing) {
      existing.lines.push(line);
      existing.itemCount += Math.max(1, Number(line?.qty) || 1);
      existing.subtotal += lineTotal(line);
      if (preview && existing.previews.length < PREVIEW_LIMIT) {
        existing.previews.push(preview);
      }
      if (!existing.shopLogo) {
        existing.shopLogo = String(line?.shopLogo ?? '').trim();
      }
      if (!existing.shopName || existing.shopName === 'Vendor') {
        existing.shopName = String(line?.shopName ?? 'Vendor').trim() || 'Vendor';
      }
    } else {
      map.set(shopId, {
        shopId,
        shopName: String(line?.shopName ?? 'Vendor').trim() || 'Vendor',
        shopLogo: String(line?.shopLogo ?? '').trim(),
        itemCount: Math.max(1, Number(line?.qty) || 1),
        subtotal: lineTotal(line),
        previews: preview ? [preview] : [],
        lines: [line],
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.subtotal - a.subtotal);
}

/**
 * @param {{
 *   group: VendorCartGroup;
 *   onPress: () => void;
 *   onDeletePress: () => void;
 *   clearing: boolean;
 * }} props
 */
function VendorCartCard({ group, onPress, onDeletePress, clearing }) {
  const letter = group.shopName.charAt(0).toUpperCase() || 'V';
  return (
    <Pressable
      style={styles.card}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${group.shopName} vendor cart, ${group.itemCount} items`}
    >
      <View style={styles.cardTop}>
        <View style={styles.shopAvatar}>
          {group.shopLogo ? (
            <Image source={{ uri: group.shopLogo }} style={styles.shopAvatarImage} />
          ) : (
            <Text style={styles.shopAvatarLetter}>{letter}</Text>
          )}
        </View>
        <View style={styles.cardMeta}>
          <Text style={styles.shopName} numberOfLines={1}>
            {group.shopName}
          </Text>
          <Text style={styles.itemCount}>
            {group.itemCount} item{group.itemCount === 1 ? '' : 's'}
          </Text>
        </View>
        <Pressable
          style={styles.deleteBtn}
          onPress={(e) => {
            e?.stopPropagation?.();
            onDeletePress();
          }}
          hitSlop={10}
          disabled={clearing}
          accessibilityRole="button"
          accessibilityLabel={`Clear ${group.shopName} vendor cart`}
        >
          {clearing ? (
            <ActivityIndicator size="small" color={DANGER} />
          ) : (
            <Icon name="trash-outline" size={20} color={DANGER} />
          )}
        </Pressable>
        <Icon name="chevron-forward" size={20} color="#9E9E9E" />
      </View>

      {group.previews.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.previewRow}
          nestedScrollEnabled
        >
          {group.previews.map((item) => (
            <View key={item.key} style={styles.previewThumb}>
              <ProductCardMedia uri={item.uri} style={styles.previewThumbMedia} />
              <View style={styles.priceBadge}>
                <Text style={styles.priceBadgeText} numberOfLines={1}>
                  {item.priceLabel}
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.cardFooter}>
        <Text style={styles.subtotalLabel}>Subtotal</Text>
        <Text style={styles.subtotalValue}>{formatNaira(group.subtotal)}</Text>
      </View>
    </Pressable>
  );
}

/**
 * @param {{ navigation: import('@react-navigation/native').NavigationProp<Record<string, object | undefined>> }} props
 */
export default function CartScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState(/** @type {VendorCartGroup[]} */ ([]));
  const [loading, setLoading] = useState(true);
  const [pendingClear, setPendingClear] = useState(/** @type {VendorCartGroup | null} */ (null));
  const [clearingShopId, setClearingShopId] = useState(0);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const lines = await getAllVendorOrders();
      setGroups(groupByShop(Array.isArray(lines) ? lines : []));
    } catch {
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        try {
          const lines = await getAllVendorOrders();
          if (cancelled) return;
          setGroups(groupByShop(Array.isArray(lines) ? lines : []));
        } catch {
          if (!cancelled) setGroups([]);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const totalItems = useMemo(
    () => groups.reduce((sum, g) => sum + g.itemCount, 0),
    [groups],
  );

  const openVendorCart = useCallback(
    (group) => {
      navigation.navigate('Vendor-order', {
        shopId: group.shopId,
        shopName: group.shopName,
        vendor: {
          id: group.shopId,
          name: group.shopName,
          logo: group.shopLogo || undefined,
        },
      });
    },
    [navigation],
  );

  const confirmClearCart = useCallback(async () => {
    const group = pendingClear;
    if (!group) return;
    const shopId = group.shopId;
    setPendingClear(null);
    setClearingShopId(shopId);
    try {
      await clearVendorOrder(shopId);
      setGroups((prev) => prev.filter((g) => g.shopId !== shopId));
    } catch {
      await reload();
    } finally {
      setClearingShopId(0);
    }
  }, [pendingClear, reload]);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 24 },
          !loading && groups.length === 0 ? styles.scrollEmpty : null,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.empty}>
            <ActivityIndicator size="large" color={TEAL} />
            <Text style={styles.emptyHint}>Loading vendor carts…</Text>
          </View>
        ) : groups.length === 0 ? (
          <View style={styles.empty}>
            <Icon name="cart-outline" size={56} color="#000000" />
            <Text style={styles.emptyTitle}>No vendor carts yet</Text>
            <Text style={styles.emptyHint}>
              Add items from a shop to start a vendor cart. Each shop has its own cart.
            </Text>
          </View>
        ) : (
          <>
            <Text style={styles.lead}>
              {groups.length} vendor cart{groups.length === 1 ? '' : 's'} · {totalItems} item
              {totalItems === 1 ? '' : 's'}
            </Text>
            {groups.map((group) => (
              <VendorCartCard
                key={String(group.shopId)}
                group={group}
                onPress={() => openVendorCart(group)}
                onDeletePress={() => setPendingClear(group)}
                clearing={clearingShopId === group.shopId}
              />
            ))}
          </>
        )}
      </ScrollView>

      <Modal
        visible={pendingClear != null}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingClear(null)}
      >
        <View style={styles.modalRoot}>
          <Pressable style={styles.modalBackdrop} onPress={() => setPendingClear(null)} />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Clear vendor cart?</Text>
            <Text style={styles.modalBody}>
              This will remove all items from{' '}
              <Text style={styles.modalBodyStrong}>
                {pendingClear?.shopName || 'this vendor'}
              </Text>
              ’s cart. You can’t undo this.
            </Text>
            <Pressable
              style={styles.modalDangerBtn}
              onPress={() => {
                void confirmClearCart();
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear all items in vendor cart"
            >
              <Text style={styles.modalDangerText}>Clear all items</Text>
            </Pressable>
            <Pressable
              style={styles.modalCancelBtn}
              onPress={() => setPendingClear(null)}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BG,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingTop: 16,
  },
  scrollEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  lead: {
    fontSize: 13,
    color: SUB,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  card: {
    marginBottom: 14,
    backgroundColor: '#FFF',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 14,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 3,
      },
      android: { elevation: 2 },
    }),
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shopAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#E8F5F1',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  shopAvatarImage: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  shopAvatarLetter: {
    fontSize: 18,
    fontWeight: '700',
    color: TEAL,
  },
  cardMeta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
    minWidth: 0,
  },
  shopName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111',
  },
  itemCount: {
    marginTop: 2,
    fontSize: 13,
    color: SUB,
  },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  previewRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    paddingRight: 4,
  },
  previewThumb: {
    width: 96,
    height: 96,
    borderRadius: 7,
    backgroundColor: '#EEE',
    overflow: 'hidden',
  },
  previewThumbMedia: {
    width: '100%',
    height: '100%',
    borderRadius: 7,
  },
  priceBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    maxWidth: '82%',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  priceBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  cardFooter: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: BORDER,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subtotalLabel: {
    fontSize: 13,
    color: SUB,
  },
  subtotalValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111',
  },
  empty: {
    alignItems: 'center',
    paddingTop: 48,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    marginTop: 16,
    fontSize: 18,
    fontWeight: '700',
    color: '#333',
  },
  emptyHint: {
    marginTop: 8,
    fontSize: 14,
    color: SUB,
    textAlign: 'center',
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  modalSheet: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D0D0D0',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111',
    marginBottom: 8,
  },
  modalBody: {
    fontSize: 14,
    lineHeight: 21,
    color: '#555',
    marginBottom: 18,
  },
  modalBodyStrong: {
    fontWeight: '700',
    color: '#111',
  },
  modalDangerBtn: {
    backgroundColor: DANGER,
    borderRadius: 7,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 8,
  },
  modalDangerText: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modalCancelBtn: {
    borderRadius: 7,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 4,
  },
  modalCancelText: {
    color: '#111',
    fontSize: 15,
    fontWeight: '700',
  },
});
