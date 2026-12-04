import { useCallback } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Entry for the customer Invoice tab: request invoice + nested destinations.
 * Mirrors the vendor Invoice hub / Products Catalog pattern.
 */
export default function InvoiceHubScreen({ navigation }) {
  const insets = useSafeAreaInsets();

  const goRequest = useCallback(() => {
    navigation.navigate('RequestInvoice');
  }, [navigation]);

  const goInvoices = useCallback(() => {
    navigation.navigate('InvoiceList');
  }, [navigation]);

  return (
    <View style={[styles.root, { paddingTop: 15 }]}>
      <TouchableOpacity
        style={styles.createPrimary}
        onPress={goRequest}
        activeOpacity={0.88}
        accessibilityRole="button"
        accessibilityLabel="Request invoice"
      >
        <Icon name="add-circle" size={22} color="#FFFFFF" />
        <Text style={[styles.createPrimaryText, styles.createPrimaryTextSpacing]}>
          Request invoice
        </Text>
      </TouchableOpacity>

      <Text style={styles.sectionLabel}>Go to</Text>
      <ScrollView
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity style={styles.optionRow} onPress={goInvoices} activeOpacity={0.85}>
          <View style={[styles.optionIcon, styles.optionIconBrand]}>
            <Icon name="document-text-outline" size={22} color="#00926e" />
          </View>
          <View style={styles.optionBody}>
            <Text style={styles.optionTitle}>Invoices</Text>
            <Text style={styles.optionDesc}>Shared requests and invoices to review or pay</Text>
          </View>
          <Icon name="chevron-forward" size={22} color="#9CA3AF" />
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F4F5F7',
    paddingHorizontal: 10,
  },
  createPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111111',
    paddingVertical: 16,
    borderRadius: 7,
    marginBottom: 28,
  },
  createPrimaryText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  createPrimaryTextSpacing: {
    marginLeft: 10,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  list: {},
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 12,
  },
  optionIcon: {
    width: 44,
    height: 44,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  optionIconBrand: {
    backgroundColor: '#E8F6F1',
  },
  optionBody: {
    flex: 1,
    minWidth: 0,
  },
  optionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111111',
  },
  optionDesc: {
    marginTop: 4,
    fontSize: 14,
    color: '#6B7280',
  },
});
