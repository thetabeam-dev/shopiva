import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSelector } from 'react-redux';
import { getVendorsOnMapByCategory } from '../../api';
import { fetchRecentlyViewedShops } from '../../api/buyer';
import { selectCommerceKind } from '../../../redux/commerceKindSlice';
import {
  commerceKindLabel,
  commerceKindOption,
  shopMatchesCommerceKind,
} from '../../utils/commerceKind';
import { normalizeVendorState, vendorStateRaw } from './Vendors';
import ShopBrowseCard from '../../components/ShopBrowseCard';

const CARD_W = Math.round(Dimensions.get('window').width * 0.62);

/**
 * @param {{ navigation: import('@react-navigation/native').NavigationProp<Record<string, object | undefined>> }} props
 */
export default function ExploreBrowse({ navigation }) {
  const commerceKind = useSelector(selectCommerceKind);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [recentShops, setRecentShops] = useState([]);

  const load = useCallback(async (isRefresh) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const rows = await getVendorsOnMapByCategory('');
      setVendors(Array.isArray(rows) ? rows : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load shops.');
      if (!isRefresh) setVendors([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(false).catch(() => {});
  }, [load]);

  const loadRecentShops = useCallback(async () => {
    try {
      const rows = await fetchRecentlyViewedShops();
      setRecentShops(Array.isArray(rows) ? rows : []);
    } catch {
      setRecentShops([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadRecentShops();
    }, [loadRecentShops]),
  );

  const kindVendors = useMemo(
    () => vendors.filter((shop) => shopMatchesCommerceKind(shop, commerceKind)),
    [vendors, commerceKind],
  );

  const kindRecentShops = useMemo(
    () => recentShops.filter((shop) => shopMatchesCommerceKind(shop, commerceKind)),
    [recentShops, commerceKind],
  );

  const sections = useMemo(() => {
    /** @type {Map<string, object[]>} */
    const groups = new Map();
    for (const vendor of kindVendors) {
      const state = normalizeVendorState(vendorStateRaw(vendor)) || 'Other';
      const list = groups.get(state) || [];
      list.push(vendor);
      groups.set(state, list);
    }
    return [...groups.entries()]
      .map(([state, shops]) => ({ state, shops }))
      .sort((a, b) => b.shops.length - a.shops.length || a.state.localeCompare(b.state));
  }, [kindVendors]);

  const openShop = (vendor) => {
    navigation.navigate('Vendor', { vendor, category: '__all__' });
  };

  return (
    <View style={styles.screen}>
      <TouchableOpacity
        style={styles.searchWrap}
        onPress={() => navigation.navigate('Explore-map')}
        accessibilityRole="button"
        accessibilityLabel="Search places on map"
      >
        <Icon name="location-outline" size={18} color="#8A8A8A" />
        <Text style={styles.searchPlaceholder}>Start your search</Text>
        <Icon name="search-outline" size={20} color="#8A8A8A" />
      </TouchableOpacity>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#00926E" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.muted}>{error}</Text>
        </View>
      ) : sections.length === 0 && !kindRecentShops.length ? (
        <View style={styles.center}>
          <View style={styles.emptyWrap}>
            <View style={styles.emptyIconWrap}>
              <Icon
                name={commerceKindOption(commerceKind).icon}
                size={28}
                color="#00926E"
              />
            </View>
            <Text style={styles.emptyTitle}>{commerceKindLabel(commerceKind)}</Text>
            <Text style={styles.muted}>
              {commerceKind === 'edible'
                ? 'No Edible Shops Are Available Yet.'
                : 'No Non-edible Shops Are Available Yet.'}
            </Text>
          </View>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#00926E" />
          }
        >
          {kindRecentShops.length ? (
            <View style={styles.section}>
              <TouchableOpacity
                style={styles.sectionHead}
                onPress={() => navigation.navigate('State-shops', { recentlyViewed: true })}
                accessibilityRole="button"
                accessibilityLabel="See all recently viewed shops"
              >
                <Text style={styles.sectionTitle} numberOfLines={1}>Recently viewed shops</Text>
                <Icon name="arrow-forward" size={20} color="#111111" />
              </TouchableOpacity>
              <FlatList
                horizontal
                data={kindRecentShops}
                keyExtractor={(item) => `recent-shop-${item.id}`}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.row}
                renderItem={({ item }) => (
                  <ShopBrowseCard item={item} width={CARD_W} onPress={() => openShop(item)} />
                )}
              />
            </View>
          ) : null}

          {sections.map((section) => (
            <View key={section.state} style={styles.section}>
              <TouchableOpacity
                style={styles.sectionHead}
                onPress={() => navigation.navigate('State-shops', { state: section.state })}
                accessibilityRole="button"
                accessibilityLabel={`See all shops in ${section.state}`}
              >
                <Text style={styles.sectionTitle} numberOfLines={1}>Shops in {section.state}</Text>
                <Icon name="arrow-forward" size={20} color="#111111" />
              </TouchableOpacity>
              <FlatList
                horizontal
                data={section.shops}
                keyExtractor={(item) => String(item.id)}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.row}
                renderItem={({ item }) => (
                  <ShopBrowseCard item={item} width={CARD_W} onPress={() => openShop(item)} />
                )}
              />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  searchWrap: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F3F4F6',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
  },
  searchPlaceholder: { flex: 1, fontSize: 16, color: '#9A9A9A' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 7,
    backgroundColor: '#E8F6F1',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
    textAlign: 'center',
    marginBottom: 6,
  },
  muted: {
    color: '#6B7280',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  scroll: { paddingBottom: 28 },
  section: { marginTop: 18 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  sectionTitle: { flex: 1, fontSize: 20, fontWeight: '700', color: '#111111', marginRight: 12 },
  row: { paddingHorizontal: 16, gap: 12 },
});
