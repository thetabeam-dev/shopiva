import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import CategoryKnowMore, { CategoryKnowMoreSheet } from '../components/CategoryKnowMore';
import { matchNigerianState, NigerianStatePickerSheet } from '../components/NigerianStatePickerModal';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import { useAuth } from '../hooks/useAuth';
import { useProfile } from '../context/ProfileContext';
import { createVendorShop, fetchOwnerShops, hasVendorShop, updateVendorShop } from '../api/shop';
import { updateUserRole } from '../api/user';
import {
  getCurrentCoordinates,
  requestLocationPermission,
  reverseGeocodeToPlace,
} from '../utils/deviceLocation';
import { useLocationLookup } from '../hooks/useLocationLookup';
import FormKeyboardAvoiding from '../components/FormKeyboardAvoiding';
import PlaceLocationField from '../components/PlaceLocationField';
import { formatMvpCategoryLabel } from '../utils/mvpCategory';
import { shopRecordHasLocation } from '../utils/shopLocation';
import {
  selectCategoriesError,
  selectCategoriesLoading,
  selectCategoryOptions,
} from '../../redux/categoriesSlice';

const BLACK = '#000000';
const PAGE_BG = '#F7F7F8';
const CARD_BG = '#FFFFFF';
const MUTED = '#8E8E93';
const BRAND = '#00926e';

const VENDOR_TYPE_OPTIONS = [
  { label: 'Reseller', value: 'reseller' },
  { label: 'Drop-shipper', value: 'dropshipper' },
  { label: 'Manufacturer', value: 'manufacturer' },
];

export default function ProfileSettings() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { signOut, activeRole, setActiveRole, isAuthenticated } = useAuth();
  const { user, refresh } = useProfile();
  const vendorMode = activeRole === 'vendor';
  const [switchBusy, setSwitchBusy] = useState(false);
  const [setupVisible, setSetupVisible] = useState(false);
  const [existingShopId, setExistingShopId] = useState(/** @type {number | null} */ (null));
  const [shopName, setShopName] = useState('');
  const [vendorType, setVendorType] = useState(/** @type {'reseller' | 'dropshipper' | 'manufacturer'} */ ('reseller'));
  const categoryOptions = useSelector(selectCategoryOptions);
  const categoriesLoading = useSelector(selectCategoriesLoading);
  const categoriesError = useSelector(selectCategoriesError);
  const [categories, setCategories] = useState(/** @type {string[]} */ ([]));
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const [categoryKnowMore, setCategoryKnowMore] = useState(
    /** @type {{ label: string; types: string[] } | null} */ (null),
  );
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [statePickerOpen, setStatePickerOpen] = useState(false);
  const [country, setCountry] = useState('Nigeria');
  const [zipcode, setZipcode] = useState('');
  const [coords, setCoords] = useState(/** @type {{ latitude: number; longitude: number } | null} */ (null));
  const [locating, setLocating] = useState(false);
  const { locate, locationOverlay } = useLocationLookup();
  const [submittingSetup, setSubmittingSetup] = useState(false);

  const closeSetupSheet = () => {
    if (submittingSetup) return;
    setCategoryKnowMore(null);
    setCategoryPickerVisible(false);
    setStatePickerOpen(false);
    setSetupVisible(false);
  };

  const setupHint = useMemo(() => {
    if (coords) {
      return `Using device coordinates: ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
    }
    return 'Location is required. Allow device location, or enter the city and state.';
  }, [coords]);

  const onAuthAction = () => {
    if (!isAuthenticated) {
      void signOut();
      return;
    }
    Alert.alert('Sign out', 'You will need to sign in again to use the app.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void signOut();
        },
      },
    ]);
  };

  useEffect(() => {
    if (!setupVisible || coords) return;
    let cancelled = false;
    (async () => {
      const granted = await requestLocationPermission();
      if (!granted) {
        Alert.alert(
          'Shop location',
          'Allow location to set your shop, or enter the city and state below.',
        );
        return;
      }
      try {
        const c = await getCurrentCoordinates();
        if (!cancelled) setCoords(c);
      } catch {
        /* manual entry remains available */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setupVisible, coords]);

  const onUseMyLocation = async () => {
    setLocating(true);
    try {
      const c = await locate();
      if (!c) return;
      setCoords(c);
      try {
        const place = await reverseGeocodeToPlace(c.latitude, c.longitude);
        if (!city.trim()) setCity(place.city || '');
        if (!stateName.trim()) setStateName(matchNigerianState(place.state || ''));
        if (!country.trim()) setCountry(place.country || '');
      } catch {
        // Silent: coordinates are still useful even when reverse geocode fails.
      }
    } catch (e) {
      Alert.alert('Location', e instanceof Error ? e.message : String(e));
    } finally {
      setLocating(false);
    }
  };

  const onToggleVendorMode = async (enabled) => {
    if (enabled === vendorMode) return;
    if (!enabled) {
      setSwitchBusy(true);
      try {
        await setActiveRole('customer');
      } finally {
        setSwitchBusy(false);
      }
      return;
    }

    if (!isAuthenticated) {
      Alert.alert('Sign in required', 'Please sign in before enabling vendor mode.');
      return;
    }

    setSwitchBusy(true);
    try {
      const hasShop = await hasVendorShop();
      if (hasShop) {
        const uid = Number(user?.id);
        const shops = Number.isFinite(uid) ? await fetchOwnerShops(uid).catch(() => []) : [];
        const shop = Array.isArray(shops) ? shops[0] : null;
        if (shop && shopRecordHasLocation(shop)) {
          await setActiveRole('vendor');
          return;
        }
        const shopId = Number(shop?.id ?? shop?.shop_id);
        setExistingShopId(Number.isFinite(shopId) && shopId > 0 ? shopId : null);
        if (shop?.name) setShopName(String(shop.name));
        setSetupVisible(true);
        return;
      }
      setExistingShopId(null);
      setSetupVisible(true);
    } catch (e) {
      Alert.alert('Vendor setup', e instanceof Error ? e.message : String(e));
    } finally {
      setSwitchBusy(false);
    }
  };

  const onCompleteVendorSetup = async () => {
    const name = shopName.trim();
    if (!existingShopId && name.length < 2) {
      Alert.alert('Shop name', 'Enter a valid shop name.');
      return;
    }
    if (!existingShopId && !categories.length) {
      Alert.alert('Category', 'Select at least one shop category.');
      return;
    }
    if (!coords || !city.trim() || !stateName.trim()) {
      Alert.alert('Shop location', 'Use your current location or choose a suggested place so we can save coordinates.');
      return;
    }

    setSubmittingSetup(true);
    try {
      const location = {
        address: address.trim() || undefined,
        city: city.trim() || undefined,
        state: stateName.trim() || undefined,
        country: country.trim() || undefined,
        zipcode: zipcode.trim() || undefined,
        ...(coords && {
          coordinates: { lat: coords.latitude, lng: coords.longitude },
        }),
      };
      const uid = Number(user?.id);
      if (existingShopId) {
        await updateVendorShop(existingShopId, uid, { location });
      } else {
        await createVendorShop({
          name,
          vendorType,
          category: categories,
          location,
        });
      }

      if (!existingShopId && !Number.isNaN(uid) && uid > 0) {
        await updateUserRole(uid, 'vendor');
      }
      await refresh().catch(() => {});
      await setActiveRole('vendor');
      setSetupVisible(false);
      Alert.alert('Vendor mode enabled', 'Your shop profile has been created.');
    } catch (e) {
      Alert.alert('Vendor setup', e instanceof Error ? e.message : String(e));
    } finally {
      setSubmittingSetup(false);
    }
  };

  return (
    <>
      {locationOverlay}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 16 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.menuCard}>
          <RoleToggleRow enabled={vendorMode} onToggle={onToggleVendorMode} busy={switchBusy} />
          <View style={styles.menuDivider} />
          <SettingsRow
            icon="mail-outline"
            title="Change email"
            onPress={() => navigation.navigate('profile-settings-email')}
          />
          <View style={styles.menuDivider} />
          <SettingsRow
            icon="lock-closed-outline"
            title="Password"
            onPress={() => navigation.navigate('profile-settings-password')}
          />
          <View style={styles.menuDivider} />
          <SettingsRow
            icon="logo-whatsapp"
            title="WhatsApp number"
            onPress={() => navigation.navigate('profile-settings-whatsapp')}
          />
          <View style={styles.menuDivider} />
          <SettingsRow
            icon="location-outline"
            title="Location"
            onPress={() => navigation.navigate('profile-settings-location')}
          />
          <View style={styles.menuDivider} />
          <SettingsRow
            icon={isAuthenticated ? 'log-out-outline' : 'log-in-outline'}
            title={isAuthenticated ? 'Sign out' : 'Sign in'}
            onPress={onAuthAction}
          />
          {isAuthenticated ? (
            <>
              <View style={styles.menuDivider} />
              <SettingsRow
                icon="trash-outline"
                title="Delete Account"
                onPress={() => navigation.navigate('profile-settings-delete-account')}
              />
            </>
          ) : null}
        </View>
      </ScrollView>

      <Modal
        visible={setupVisible}
        transparent
        animationType="slide"
        onRequestClose={closeSetupSheet}
      >
        <View style={styles.modalRoot}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={closeSetupSheet}
          />
          <FormKeyboardAvoiding offset={0} style={{ width: '100%' }}>
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <Text style={styles.sheetTitle}>Set up vendor mode</Text>
              <TouchableOpacity
                onPress={closeSetupSheet}
                disabled={submittingSetup}
                style={styles.sheetCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Icon name="close" size={26} color={submittingSetup ? MUTED : BLACK} />
              </TouchableOpacity>
            </View>
            <Text style={styles.sheetSub}>
              First time only. Provide your shop details to enable vendor navigation.
            </Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.sheetBody}
            >
              <LabeledInput label="Shop name" value={shopName} onChangeText={setShopName} placeholder="e.g. Comfort Wear Hub" />

              <Text style={styles.label}>Vendor type</Text>
              <View style={styles.chipsWrap}>
                {VENDOR_TYPE_OPTIONS.map((opt) => {
                  const selected = vendorType === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => setVendorType(/** @type {'reseller' | 'dropshipper' | 'manufacturer'} */ (opt.value))}
                      style={({ pressed }) => [
                        styles.chip,
                        selected && styles.chipSelected,
                        pressed && styles.chipPressed,
                      ]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{opt.label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.label}>
                Categories <Text style={styles.required}>*</Text>
              </Text>
              <Pressable
                style={styles.dropdown}
                onPress={() => setCategoryPickerVisible(true)}
                disabled={submittingSetup || categoriesLoading || categoryOptions.length === 0}
              >
                <Text
                  style={categories.length ? styles.dropdownSelectedText : styles.dropdownPlaceholder}
                  numberOfLines={2}
                >
                  {categoriesLoading
                    ? 'Loading categories...'
                    : categories.length
                      ? categories.map(value => formatMvpCategoryLabel(value)).join(', ')
                      : 'Select categories'}
                </Text>
                <Icon name="chevron-down" size={18} color={MUTED} />
              </Pressable>
              {categoriesError ? <Text style={styles.locationHint}>{categoriesError}</Text> : null}

              <Text style={styles.label}>Shop location</Text>
              <Text style={styles.locationHint}>Use your location or choose a suggested place. Coordinates are saved with it.</Text>
              <PlaceLocationField
                onClear={() => setCoords(null)}
                onPlace={(place) => {
                  setCity(place.city);
                  if (place.state) setStateName(matchNigerianState(place.state) || place.state);
                  if (place.country) setCountry(place.country);
                  setCoords({ latitude: place.latitude, longitude: place.longitude });
                }}
              />
              <LabeledInput label="Address (optional)" value={address} onChangeText={setAddress} placeholder="Street address" />
              <View style={styles.inputBlock}>
                <Text style={styles.label}>State<Text style={styles.required}> *</Text></Text>
                <Pressable
                  style={[styles.input, styles.statePicker]}
                  onPress={() => setStatePickerOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Select state"
                >
                  <Text style={stateName ? styles.stateValue : styles.statePlaceholder}>
                    {stateName || 'Select a state'}
                  </Text>
                  <Icon name="chevron-down" size={18} color={MUTED} />
                </Pressable>
              </View>
              <LabeledInput label="Country" value={country} onChangeText={setCountry} placeholder="Country" />
              <LabeledInput label="Zip code (optional)" value={zipcode} onChangeText={setZipcode} placeholder="Zip code" />
            </ScrollView>

            <TouchableOpacity
              style={[styles.primaryBtn, submittingSetup && styles.primaryBtnDisabled]}
              onPress={() => {
                void onCompleteVendorSetup();
              }}
              disabled={submittingSetup}
              activeOpacity={0.9}
            >
              {submittingSetup ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Create shop and enable vendor mode</Text>
              )}
            </TouchableOpacity>
          </View>
          </FormKeyboardAvoiding>

          {/* Nested RN Modals fail on iOS — keep pickers as overlays inside this Modal. */}
          {categoryPickerVisible ? (
            <View style={styles.nestedOverlay} pointerEvents="box-none">
              <Pressable
                style={styles.modalBackdrop}
                onPress={() => {
                  setCategoryKnowMore(null);
                  setCategoryPickerVisible(false);
                }}
              />
              <View
                style={[
                  styles.sheet,
                  { paddingBottom: Math.max(insets.bottom, 16) + 8, maxHeight: '70%' },
                ]}
              >
                <View style={styles.sheetHandle} />
                <Text style={styles.sheetTitle}>Categories</Text>
                <Text style={styles.sheetSub}>Select every category this shop sells.</Text>
                <ScrollView
                  style={styles.sheetScroll}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator
                  nestedScrollEnabled
                >
                  {categoryOptions.map(opt => {
                    const selected = categories.includes(opt.value);
                    return (
                      <View
                        key={opt.value}
                        style={[styles.pickerItem, selected && styles.pickerItemSelected]}
                      >
                        <Pressable
                          style={styles.pickerItemCopy}
                          onPress={() => {
                            if (!selected && categories.length >= 3) {
                              Alert.alert(
                                'Category limit',
                                'A shop can have at most 3 categories. Remove one before adding another.',
                              );
                              return;
                            }
                            setCategories(current =>
                              selected
                                ? current.filter(item => item !== opt.value)
                                : [...current, opt.value],
                            );
                          }}
                        >
                          <Text style={styles.pickerItemText}>{opt.label}</Text>
                        </Pressable>
                        <CategoryKnowMore
                          label={opt.label}
                          productTypes={opt.productTypes}
                          onOpen={setCategoryKnowMore}
                        />
                        {selected ? <Icon name="checkmark-circle" size={22} color={BRAND} /> : null}
                      </View>
                    );
                  })}
                </ScrollView>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => {
                    setCategoryKnowMore(null);
                    setCategoryPickerVisible(false);
                  }}
                  activeOpacity={0.9}
                >
                  <Text style={styles.primaryBtnText}>Done</Text>
                </TouchableOpacity>
              </View>
              {categoryKnowMore ? (
                <View style={styles.nestedOverlay}>
                  <CategoryKnowMoreSheet
                    label={categoryKnowMore.label}
                    types={categoryKnowMore.types}
                    onClose={() => setCategoryKnowMore(null)}
                  />
                </View>
              ) : null}
            </View>
          ) : null}

          {statePickerOpen ? (
            <View style={styles.nestedOverlay}>
              <NigerianStatePickerSheet
                selected={stateName}
                onClose={() => setStatePickerOpen(false)}
                onSelect={(next) => {
                  setStateName(next);
                  setStatePickerOpen(false);
                }}
              />
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

function LabeledInput({ label, required, value, onChangeText, placeholder }) {
  return (
    <View style={styles.inputBlock}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.required}> *</Text> : null}
      </Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#A0A0A0"
        autoCapitalize="words"
      />
    </View>
  );
}

function SettingsRow({ icon, title, onPress }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
      onPress={onPress}
    >
      <View style={styles.menuLeft}>
        <Icon name={icon} size={22} color={BLACK} />
        <Text style={styles.menuTitle}>{title}</Text>
      </View>
      <Icon name="chevron-forward" size={20} color={BLACK} />
    </Pressable>
  );
}

function RoleToggleRow({ enabled, onToggle, busy }) {
  return (
    <View style={styles.menuRow}>
      <View style={styles.menuLeft}>
        <Icon name="swap-horizontal-outline" size={22} color={BLACK} />
        <View style={styles.roleTextCol}>
          <Text style={styles.menuTitle}>Vendor mode</Text>
          <Text style={styles.roleHint}>{enabled ? 'Using vendor navigation' : 'Using customer navigation'}</Text>
        </View>
      </View>
      {busy ? (
        <ActivityIndicator color={BRAND} />
      ) : (
        <Switch
          value={enabled}
          onValueChange={(v) => {
            void onToggle(v);
          }}
          trackColor={{ false: '#E5E5EA', true: '#C8F5E8' }}
          thumbColor={enabled ? '#00926e' : '#F4F4F5'}
          ios_backgroundColor="#E5E5EA"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: PAGE_BG,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  intro: {
    fontSize: 14,
    color: MUTED,
    lineHeight: 20,
    marginBottom: 16,
  },
  menuCard: {
    backgroundColor: CARD_BG,
    borderRadius: 7,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#ECECEC',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 8,
      },
      android: { elevation: 2 },
    }),
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  menuRowPressed: {
    backgroundColor: '#FAFAFA',
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  menuTitle: {
    fontSize: 15,
    fontWeight: '500',
    color: BLACK,
    flex: 1,
  },
  roleTextCol: {
    flex: 1,
  },
  roleHint: {
    marginTop: 2,
    fontSize: 12,
    color: MUTED,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  nestedOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 20,
    elevation: 20,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    maxHeight: '92%',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  sheetScroll: {
    flexGrow: 0,
    flexShrink: 1,
    maxHeight: 460,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 7,
    backgroundColor: '#D8D8D8',
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  sheetTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: BLACK,
    flex: 1,
    paddingRight: 8,
  },
  sheetCloseBtn: {
    padding: 4,
    marginTop: -2,
    marginRight: -4,
  },
  sheetSub: {
    marginTop: 6,
    marginBottom: 14,
    fontSize: 13,
    color: MUTED,
    lineHeight: 19,
  },
  sheetBody: {
    paddingBottom: 14,
  },
  inputBlock: {
    marginBottom: 12,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#222222',
    marginBottom: 6,
  },
  statePicker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stateValue: { fontSize: 14, color: '#111111' },
  statePlaceholder: { fontSize: 14, color: '#A0A0A0' },
  input: {
    height: 46,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    borderRadius: 7,
    paddingHorizontal: 12,
    color: '#111111',
    fontSize: 14,
    backgroundColor: '#FFFFFF',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  required: {
    color: '#C62828',
    fontWeight: '700',
  },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E4E4E7',
    gap: 8,
  },
  pickerItemSelected: {
    backgroundColor: '#F3FAF7',
  },
  pickerItemCopy: { flex: 1 },
  pickerItemText: {
    fontSize: 15,
    color: '#222222',
  },
  dropdown: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dropdownList: {
    borderRadius: 7,
    borderColor: '#E4E4E7',
  },
  dropdownPlaceholder: {
    flex: 1,
    fontSize: 14,
    color: '#A0A0A0',
  },
  dropdownSelectedText: {
    flex: 1,
    fontSize: 14,
    color: '#111111',
  },
  dropdownItemText: {
    fontSize: 14,
    color: '#111111',
  },
  dropdownSearch: {
    height: 40,
    fontSize: 14,
    borderRadius: 7,
    borderColor: '#E4E4E7',
  },
  chip: {
    borderWidth: 1,
    borderColor: '#DEDEDE',
    borderRadius: 7,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
  },
  chipSelected: {
    borderColor: BRAND,
    backgroundColor: '#E8F8F2',
  },
  chipPressed: {
    opacity: 0.8,
  },
  chipText: {
    color: '#333333',
    fontSize: 13,
    fontWeight: '500',
  },
  chipTextSelected: {
    color: BRAND,
  },
  locationHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  locationBtn: {
    minHeight: 32,
    borderWidth: 1,
    borderColor: BRAND,
    borderRadius: 7,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  locationBtnText: {
    color: BRAND,
    fontSize: 12,
    fontWeight: '600',
  },
  locationHint: {
    marginTop: 5,
    marginBottom: 10,
    fontSize: 12,
    color: MUTED,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 7,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  primaryBtnDisabled: {
    opacity: 0.75,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#ECECEC',
    marginLeft: 48,
  },
});
