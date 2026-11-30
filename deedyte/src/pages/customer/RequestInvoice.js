import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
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
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { reverseGeocodeToPlace } from '../../utils/deviceLocation';
import { useLocationLookup } from '../../hooks/useLocationLookup';
import NigerianStatePickerModal, { matchNigerianState } from '../../components/NigerianStatePickerModal';
import { formatShippingAddress } from '../../utils/shippingAddress';
import { useProfile } from '../../context/ProfileContext';
import { createInvoiceRequest } from '../../api/invoices';
import { invoiceShareUrlFromRow, shareInvoiceLink } from '../../utils/invoiceShare';
import zones from '../../json/zones.json';

const BRAND = '#00926E';
const BG = '#F3F4F6';
const CARD = '#EEF0F3';
const SURFACE = '#FFFFFF';
const TEXT = '#111111';
const MUTED = '#8A8F98';
const BORDER = '#E0E0E0';
const RADIUS = 7;

function profileDisplayName(user) {
  const fromParts = [String(user?.fname ?? '').trim(), String(user?.lname ?? '').trim()]
    .filter(Boolean)
    .join(' ')
    .trim();
  return (
    String(user?.displayName ?? '').trim() ||
    String(user?.profileName ?? '').trim() ||
    fromParts ||
    ''
  );
}

function citiesForState(stateName) {
  return zones.find((zone) => zone.name === stateName)?.cities ?? [];
}

function matchCity(stateName, raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return '';
  return citiesForState(stateName).find((city) => city.toLowerCase() === value) ?? '';
}

function matchCityLoose(stateName, candidates) {
  const cities = citiesForState(stateName);
  const values = candidates.map((item) => String(item ?? '').trim().toLowerCase()).filter(Boolean);
  for (const value of values) {
    const exact = cities.find((city) => city.toLowerCase() === value);
    if (exact) return exact;
  }
  for (const value of values) {
    const close = cities.find((city) => {
      const name = city.toLowerCase();
      return name.includes(value) || value.includes(name);
    });
    if (close) return close;
  }
  return '';
}

/**
 * Customer Request Invoice — customer info + shipping address for delivery.
 * The vendor builds the priced invoice from this request.
 */
export default function RequestInvoiceScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user } = useProfile();
  const { locate, locationOverlay } = useLocationLookup();

  const [customerName, setCustomerName] = useState(() => profileDisplayName(user));
  const [customerPhone, setCustomerPhone] = useState(() => String(user?.phone ?? '').trim());
  const [customerEmail, setCustomerEmail] = useState(() => String(user?.email ?? '').trim());
  const [street, setStreet] = useState('');
  const [area1, setArea1] = useState('');
  const [area2, setArea2] = useState('');
  const [stateName, setStateName] = useState('');
  const [city, setCity] = useState('');
  const [zip, setZip] = useState('');
  const [coords, setCoords] = useState(
    /** @type {{ latitude: number; longitude: number } | null} */ (null),
  );
  const [isLocating, setIsLocating] = useState(false);
  const [statePickerOpen, setStatePickerOpen] = useState(false);
  const [cityPickerOpen, setCityPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [successRequest, setSuccessRequest] = useState(
    /** @type {{ customer: { name: string; phone: string; email: string }; shippingAddress: Record<string, unknown>; shareUrl?: string } | null} */ (
      null
    ),
  );

  useEffect(() => {
    const nextName = profileDisplayName(user);
    const nextPhone = String(user?.phone ?? '').trim();
    const nextEmail = String(user?.email ?? '').trim();
    if (nextName) setCustomerName((prev) => prev || nextName);
    if (nextPhone) setCustomerPhone((prev) => prev || nextPhone);
    if (nextEmail) setCustomerEmail((prev) => prev || nextEmail);
  }, [user]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => null,
    });
  }, [navigation]);

  const onUseCurrentLocation = useCallback(async () => {
    if (isLocating) return;
    setIsLocating(true);
    try {
      const nextCoords = await locate();
      if (!nextCoords) return;
      const place = await reverseGeocodeToPlace(nextCoords.latitude, nextCoords.longitude);
      const nextStreet = String(place?.street ?? '').trim();
      const nextZip = String(place?.zip ?? '').trim();
      const nextState = matchNigerianState(String(place?.state ?? ''));
      const nextCity = nextState
        ? matchCityLoose(nextState, [place?.suburb, place?.town, place?.city, place?.neighbourhood])
        : '';
      const areaCandidates = [place?.suburb, place?.town, place?.neighbourhood, place?.city]
        .map((item) => String(item ?? '').trim())
        .filter(Boolean);
      const nextArea1 =
        areaCandidates.find((item) => item.toLowerCase() !== nextCity.toLowerCase()) ||
        areaCandidates[0] ||
        '';
      const nextArea2 =
        areaCandidates.find(
          (item) =>
            item.toLowerCase() !== nextArea1.toLowerCase() &&
            item.toLowerCase() !== nextCity.toLowerCase(),
        ) || '';
      if (nextStreet) setStreet(nextStreet);
      if (nextArea1) setArea1(nextArea1);
      if (nextArea2) setArea2(nextArea2);
      if (nextZip) setZip(nextZip);
      if (nextState) setStateName(nextState);
      if (nextCity) setCity(nextCity);
      setCoords(nextCoords);
    } catch (err) {
      Alert.alert('Location', err instanceof Error ? err.message : 'Could not access your location.');
    } finally {
      setIsLocating(false);
    }
  }, [isLocating, locate]);

  const onRequest = useCallback(async () => {
    if (submitting) return;
    const nextName = String(customerName).trim();
    const nextPhone = String(customerPhone).trim();
    const nextEmail = String(customerEmail).trim();
    const nextStreet = String(street).trim();
    const nextArea1 = String(area1).trim();
    const nextArea2 = String(area2).trim();
    const nextState = String(stateName).trim();
    const nextCity = String(city).trim();
    const nextZip = String(zip).trim();

    if (nextName.length < 2) {
      Alert.alert('Name required', 'Enter your full name so the vendor knows who to invoice.');
      return;
    }
    if (nextPhone.length < 7) {
      Alert.alert('Phone required', 'Enter a phone number the vendor can reach you on.');
      return;
    }
    if (!nextEmail.includes('@')) {
      Alert.alert('Email required', 'Enter a valid email for this invoice request.');
      return;
    }
    if (nextStreet.length < 2) {
      Alert.alert('Street address required', 'Enter the street where you want to receive delivery.');
      return;
    }
    if (!nextArea1) {
      Alert.alert('Area required', 'Enter a junction or landmark.');
      return;
    }
    if (!nextState) {
      Alert.alert('State required', 'Select a state.');
      return;
    }
    if (!nextCity) {
      Alert.alert('City required', 'Select a city.');
      return;
    }

    const customer = {
      name: nextName,
      phone: nextPhone,
      email: nextEmail,
    };
    const shippingAddress = {
      street: nextStreet,
      area1: nextArea1,
      area2: nextArea2,
      junction: nextArea1,
      city: nextCity,
      state: nextState,
      zip: nextZip,
      country: 'Nigeria',
      label: [nextCity, nextState].filter(Boolean).join(', '),
      latitude: coords?.latitude,
      longitude: coords?.longitude,
    };
    setSubmitting(true);
    try {
      const invoice = await createInvoiceRequest({
        customer,
        shippingAddress,
      });
      const shareUrl = invoiceShareUrlFromRow(invoice);
      setSuccessRequest({ customer, shippingAddress, shareUrl, invoice });
      setSuccessOpen(true);
    } catch (err) {
      Alert.alert('Request failed', err instanceof Error ? err.message : 'Could not send invoice request.');
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    customerName,
    customerPhone,
    customerEmail,
    street,
    area1,
    area2,
    stateName,
    city,
    zip,
    coords,
  ]);

  const onSuccessClose = useCallback(() => {
    setSuccessOpen(false);
    navigation.goBack();
  }, [navigation]);

  const onShareLink = useCallback(async () => {
    if (successRequest?.invoice) {
      await shareInvoiceLink(successRequest.invoice);
      return;
    }
    const url = String(successRequest?.shareUrl ?? '').trim();
    if (!url) return;
    await shareInvoiceLink({ share_url: url });
  }, [successRequest]);

  return (
    <View style={[styles.root, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      {locationOverlay}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionLabel}>Your details</Text>
          <Text style={styles.intro}>
            Add your contact details and shipping address, then share the link with any vendor. Whoever opens it can fill in the invoice.
          </Text>

          <View style={styles.card}>
            <Text style={styles.label}>Full name</Text>
            <TextInput
              style={styles.input}
              value={customerName}
              onChangeText={setCustomerName}
              placeholder="Your full name"
              placeholderTextColor="#AAA"
              editable={!submitting}
              autoCapitalize="words"
            />

            <Text style={styles.label}>Phone</Text>
            <TextInput
              style={styles.input}
              value={customerPhone}
              onChangeText={setCustomerPhone}
              placeholder="08012345678"
              placeholderTextColor="#AAA"
              editable={!submitting}
              keyboardType="phone-pad"
            />

            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              value={customerEmail}
              onChangeText={setCustomerEmail}
              placeholder="you@email.com"
              placeholderTextColor="#AAA"
              editable={!submitting}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>Shipping address</Text>
          <Text style={styles.intro}>
            Where you want to receive this order. The vendor uses this to price shipping.
          </Text>

          <View style={styles.card}>
            <TouchableOpacity
              style={[styles.locationBtn, isLocating && styles.locationBtnDisabled]}
              activeOpacity={0.85}
              disabled={isLocating || submitting}
              onPress={() => {
                void onUseCurrentLocation();
              }}
              accessibilityRole="button"
              accessibilityLabel="Use current location"
            >
              {isLocating ? (
                <ActivityIndicator size="small" color={BRAND} />
              ) : (
                <Icon name="locate-outline" size={16} color={BRAND} />
              )}
              <Text style={styles.locationBtnText}>
                {isLocating ? 'Locating…' : 'Use current location'}
              </Text>
            </TouchableOpacity>

            <Text style={styles.label}>Street address</Text>
            <TextInput
              style={styles.input}
              value={street}
              onChangeText={setStreet}
              placeholder="123 Main Street"
              placeholderTextColor="#AAA"
              editable={!submitting}
            />

            <Text style={styles.label}>Area 1 (e.g. junction / landmark)</Text>
            <TextInput
              style={styles.input}
              value={area1}
              onChangeText={setArea1}
              placeholder="Estate, landmark, or nearest bus stop"
              placeholderTextColor="#AAA"
              editable={!submitting}
            />

            <Text style={styles.label}>Area 2 (optional)</Text>
            <TextInput
              style={styles.input}
              value={area2}
              onChangeText={setArea2}
              placeholder="Extra landmark or direction"
              placeholderTextColor="#AAA"
              editable={!submitting}
            />

            <Text style={styles.label}>State</Text>
            <Pressable
              onPress={() => setStatePickerOpen(true)}
              style={styles.select}
              disabled={submitting}
            >
              <Text style={stateName ? styles.selectValue : styles.selectPlaceholder}>
                {stateName || 'Select a state'}
              </Text>
              <Icon name="chevron-down" size={18} color={MUTED} />
            </Pressable>

            <Text style={styles.label}>City</Text>
            <Pressable
              onPress={() => {
                if (!stateName) {
                  Alert.alert('Select a state', 'Select a state before choosing a city.');
                  return;
                }
                setCityPickerOpen(true);
              }}
              style={styles.select}
              disabled={submitting}
            >
              <Text style={city ? styles.selectValue : styles.selectPlaceholder}>
                {city || (stateName ? 'Select a city' : 'Select a state first')}
              </Text>
              <Icon name="chevron-down" size={18} color={MUTED} />
            </Pressable>

            <Text style={styles.label}>ZIP / Postal code (optional)</Text>
            <TextInput
              style={styles.input}
              value={zip}
              onChangeText={setZip}
              placeholder="101241"
              placeholderTextColor="#AAA"
              editable={!submitting}
            />
          </View>
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity
            style={[styles.requestBtn, submitting && styles.requestBtnDisabled]}
            activeOpacity={0.85}
            disabled={submitting}
            onPress={onRequest}
            accessibilityRole="button"
            accessibilityLabel="Request invoice"
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.requestBtnText}>Request</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <NigerianStatePickerModal
        visible={statePickerOpen}
        selected={stateName}
        onClose={() => setStatePickerOpen(false)}
        onSelect={(next) => {
          setStateName(next);
          setCity((prev) => matchCity(next, prev));
          setStatePickerOpen(false);
        }}
      />

      <Modal
        visible={cityPickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setCityPickerOpen(false)}
      >
        <View style={styles.pickerRoot}>
          <Pressable style={styles.pickerBackdrop} onPress={() => setCityPickerOpen(false)} />
          <View style={[styles.pickerSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.handle} />
            <Text style={styles.pickerTitle}>Select city</Text>
            <FlatList
              data={citiesForState(stateName)}
              keyExtractor={(item) => item}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => {
                const selected = item === city;
                return (
                  <Pressable
                    onPress={() => {
                      setCity(item);
                      setCityPickerOpen(false);
                    }}
                    style={styles.cityRow}
                  >
                    <Text style={[styles.cityRowText, selected ? styles.cityRowTextSelected : null]}>
                      {item}
                    </Text>
                    {selected ? <Icon name="checkmark" size={18} color={BRAND} /> : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>

      <Modal
        visible={successOpen}
        transparent
        animationType="slide"
        onRequestClose={onSuccessClose}
      >
        <View style={styles.successRoot}>
          <Pressable style={styles.successBackdrop} onPress={onSuccessClose} />
          <View style={[styles.successSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.handle} />
            <View style={styles.successIconWrap}>
              <Icon name="checkmark-circle" size={36} color={BRAND} />
            </View>
            <Text style={styles.successTitle}>Share this request</Text>
            {successRequest ? (
              <View style={styles.successBody}>
                <Text style={styles.successName}>{successRequest.customer.name}</Text>
                <Text style={styles.successMeta}>{successRequest.customer.phone}</Text>
                <Text style={styles.successMeta}>{successRequest.customer.email}</Text>
                <Text style={styles.successShipLabel}>Deliver to</Text>
                <Text style={styles.successShip}>
                  {formatShippingAddress(successRequest.shippingAddress)}
                </Text>
                {successRequest.shareUrl ? (
                  <Text style={styles.successLink} selectable>
                    {successRequest.shareUrl}
                  </Text>
                ) : null}
                <Text style={styles.successHint}>
                  Send this link to a vendor. When they open it, they can add items, shipping fee, and delivery time — then we’ll notify you to pay.
                </Text>
              </View>
            ) : null}
            {successRequest?.shareUrl ? (
              <TouchableOpacity
                style={styles.successBtn}
                activeOpacity={0.85}
                onPress={() => {
                  void onShareLink();
                }}
                accessibilityRole="button"
                accessibilityLabel="Share link"
              >
                <Text style={styles.successBtnText}>Share link</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[styles.successBtn, styles.successBtnSecondary, successRequest?.shareUrl ? styles.successBtnSpaced : null]}
              activeOpacity={0.85}
              onPress={onSuccessClose}
              accessibilityRole="button"
              accessibilityLabel="Done"
            >
              <Text style={[styles.successBtnText, styles.successBtnSecondaryText]}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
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
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
  },
  sectionLabel: {
    fontSize: 22,
    fontWeight: '800',
    color: TEXT,
    marginBottom: 8,
  },
  sectionLabelSpaced: {
    marginTop: 22,
  },
  intro: {
    fontSize: 14,
    lineHeight: 20,
    color: MUTED,
    marginBottom: 16,
  },
  card: {
    backgroundColor: CARD,
    borderRadius: RADIUS,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 18,
  },
  locationBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 146, 110, 0.35)',
    backgroundColor: 'rgba(0, 146, 110, 0.08)',
    borderRadius: RADIUS,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 8,
    gap: 6,
  },
  locationBtnDisabled: { opacity: 0.7 },
  locationBtnText: {
    color: BRAND,
    fontSize: 13,
    fontWeight: '700',
  },
  label: {
    fontSize: 12,
    color: MUTED,
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: SURFACE,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    fontSize: 16,
    color: TEXT,
  },
  select: {
    backgroundColor: SURFACE,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 14 : 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectValue: {
    fontSize: 16,
    color: TEXT,
    flex: 1,
    marginRight: 8,
  },
  selectPlaceholder: {
    fontSize: 16,
    color: '#AAA',
    flex: 1,
    marginRight: 8,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 8,
    backgroundColor: BG,
  },
  requestBtn: {
    backgroundColor: BRAND,
    borderRadius: RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    minHeight: 52,
  },
  requestBtnDisabled: {
    opacity: 0.7,
  },
  requestBtnText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  pickerRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  pickerBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  pickerSheet: {
    backgroundColor: SURFACE,
    borderTopLeftRadius: RADIUS,
    borderTopRightRadius: RADIUS,
    maxHeight: '70%',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E0E0E0',
    marginBottom: 12,
  },
  pickerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: TEXT,
    marginBottom: 8,
  },
  cityRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#EFEFEF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cityRowText: {
    fontSize: 16,
    color: TEXT,
  },
  cityRowTextSelected: {
    color: BRAND,
    fontWeight: '700',
  },
  successRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  successBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  successSheet: {
    backgroundColor: SURFACE,
    borderTopLeftRadius: RADIUS,
    borderTopRightRadius: RADIUS,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  successIconWrap: {
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 10,
  },
  successTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: TEXT,
    textAlign: 'center',
    marginBottom: 14,
  },
  successBody: {
    marginBottom: 18,
  },
  successName: {
    fontSize: 16,
    fontWeight: '700',
    color: TEXT,
    textAlign: 'center',
  },
  successMeta: {
    marginTop: 4,
    fontSize: 14,
    color: MUTED,
    textAlign: 'center',
  },
  successShipLabel: {
    marginTop: 14,
    fontSize: 12,
    fontWeight: '700',
    color: MUTED,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  successShip: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    color: TEXT,
    textAlign: 'center',
  },
  successHint: {
    marginTop: 14,
    fontSize: 13,
    lineHeight: 18,
    color: MUTED,
    textAlign: 'center',
  },
  successLink: {
    marginTop: 14,
    fontSize: 13,
    lineHeight: 18,
    color: BRAND,
    textAlign: 'center',
    fontWeight: '600',
  },
  successBtn: {
    backgroundColor: BRAND,
    borderRadius: RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  successBtnSpaced: {
    marginTop: 10,
  },
  successBtnSecondary: {
    backgroundColor: '#EEF0F3',
  },
  successBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  successBtnSecondaryText: {
    color: TEXT,
  },
});
