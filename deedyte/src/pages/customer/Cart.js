import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Image,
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
  getAllVendorOrders,
  lineTotal,
} from '../../utils/vendorOrderCart';

const BG = '#F8F8F8';
const TEAL = '#00926e';
const BORDER = '#E0E0E0';
const SUB = '#757575';

/**
 * @typedef {{
 *   shopId: number;
 *   shopName: string;
 *   shopLogo: string;
 *   itemCount: number;
 *   subtotal: number;
 *   previewImages: string[];
 *   lines: import('../../utils/vendorOrderCart').VendorOrderLine[];
 * }} VendorCartGroup
 */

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
    const image = String(line?.image ?? '').trim();
    if (existing) {
      existing.lines.push(line);
      existing.itemCount += Math.max(1, Number(line?.qty) || 1);
      existing.subtotal += lineTotal(line);
      if (image && existing.previewImages.length < 3) {
        existing.previewImages.push(image);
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
        previewImages: image ? [image] : [],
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
 * }} props
 */
function VendorCartCard({ group, onPress }) {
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
        <Icon name="chevron-forward" size={20} color="#9E9E9E" />
      </View>

      {group.previewImages.length > 0 ? (
        <View style={styles.previewRow}>
          {group.previewImages.map((uri, idx) => (
            <View key={`${group.shopId}-${idx}`} style={styles.previewThumb}>
              <ProductCardMedia uri={uri} style={styles.previewThumbMedia} />
            </View>
          ))}
        </View>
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
              />
            ))}
          </>
        )}
      </ScrollView>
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
  previewRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  previewThumb: {
    width: 56,
    height: 56,
    borderRadius: 7,
    backgroundColor: '#EEE',
    overflow: 'hidden',
  },
  previewThumbMedia: {
    width: '100%',
    height: '100%',
    borderRadius: 7,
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
});
