import { useCallback, useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../hooks/useAuth';
import { signedOutAuthIntent } from '../../auth/session';
import { AUTH } from './theme';
import { queueProductLink } from '../../auth/deferredLink';
import {
  iosDeferredRecoveryNeeded,
  recoverIosDeferredLinkFromPaste,
} from '../../services/deferredDeepLinkService';

/**
 * Pre-auth role choice (customer vs vendor).
 * Skipping login enters the app as a guest.
 */
export default function AuthPurposeScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { setPreAuthChoice } = useAuth();
  const [recoveryNeeded, setRecoveryNeeded] = useState(false);

  useEffect(() => {
    void iosDeferredRecoveryNeeded().then(setRecoveryNeeded);
  }, []);

  const recoverInstallLink = useCallback(async () => {
    const link = await recoverIosDeferredLinkFromPaste();
    setRecoveryNeeded(false);
    if (link) await queueProductLink(link);
  }, []);

  const goAuth = useCallback(async (intentRole, allowSkip) => {
    void setPreAuthChoice(intentRole);
    const intent = await signedOutAuthIntent();
    navigation.navigate('AuthMethod', { allowSkip, intentRole, intent });
  }, [navigation, setPreAuthChoice]);

  const goCustomer = useCallback(() => {
    void goAuth('customer', true);
  }, [goAuth]);

  const goVendor = useCallback(() => {
    void goAuth('vendor', false);
  }, [goAuth]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }]}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>How will you use Deedyte?</Text>
        <Text style={styles.sub}>
          Choose your path. Vendor access requires sign in, while customer browsing can continue as guest.
        </Text>

        {recoveryNeeded ? (
          <TouchableOpacity style={styles.card} onPress={() => void recoverInstallLink()} activeOpacity={0.88}>
            <Text style={styles.cardTitle}>Paste install link</Text>
            <Text style={styles.cardDesc}>
              If you copied a DeeDyte link before installing, paste it here to open the original page.
            </Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.card}
          onPress={goCustomer}
          activeOpacity={0.88}
        >
          <Icon name="bag-handle-outline" size={40} color="#000000" />
          <Text style={styles.cardTitle}>Customer (Buyer)</Text>
          <Text style={styles.cardDesc}>Browse stores and discover products as a customer.</Text>
          <Text style={styles.cardHint}>Login is optional (skip available)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.card, styles.cardAlt]}
          onPress={goVendor}
          activeOpacity={0.88}
        >
          <Icon name="storefront-outline" size={40} color="#000000" />
          <Text style={styles.cardTitle}>Vendor (Seller)</Text>
          <Text style={styles.cardDesc}>Set up your shop and manage vendor operations.</Text>
          <Text style={styles.cardHint}>Login is required</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: AUTH.bg,
    paddingHorizontal: 24,
  },
  scroll: {
    paddingBottom: 32,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: AUTH.text,
    marginBottom: 8,
  },
  sub: {
    fontSize: 15,
    color: AUTH.textMuted,
    marginBottom: 28,
    lineHeight: 22,
  },
  card: {
    borderWidth: 1,
    borderColor: AUTH.border,
    borderRadius: 7,
    padding: 20,
    marginBottom: 16,
    backgroundColor: AUTH.inputBg,
  },
  cardAlt: {
    borderColor: AUTH.primary,
    borderWidth: 2,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: AUTH.text,
    marginTop: 12,
  },
  cardDesc: {
    fontSize: 14,
    color: AUTH.textMuted,
    marginTop: 6,
    lineHeight: 20,
  },
  cardHint: {
    fontSize: 12,
    color: AUTH.primary,
    marginTop: 12,
    fontWeight: '600',
  },
});
