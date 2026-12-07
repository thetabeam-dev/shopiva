import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const BRAND = '#00926E';
const BLACK = '#111111';
const MUTED = '#667781';
const CARD_RADIUS = 7;

/**
 * Buyer chooses pickup at the vendor vs delivery to their address.
 * @param {{
 *   visible: boolean;
 *   onCancel: () => void;
 *   onPickPickup: () => void;
 *   onPickDelivery: () => void;
 * }} props
 */
export default function ChatFulfillmentChoiceModal({
  visible,
  onCancel,
  onPickPickup,
  onPickDelivery,
}) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>How do you want your order?</Text>
          <Text style={styles.hint}>Choose pickup or delivery before we continue.</Text>

          <Pressable
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
            onPress={onPickPickup}
            accessibilityRole="button"
            accessibilityLabel="Pick up from vendor"
          >
            <View style={styles.optionIcon}>
              <Icon name="storefront-outline" size={22} color={BRAND} />
            </View>
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Pick up from vendor</Text>
              <Text style={styles.optionSub}>
                No shipping fee. The vendor will share the pickup location on the invoice.
              </Text>
            </View>
            <Icon name="chevron-forward" size={18} color={MUTED} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
            onPress={onPickDelivery}
            accessibilityRole="button"
            accessibilityLabel="Deliver to my address"
          >
            <View style={styles.optionIcon}>
              <Icon name="bicycle-outline" size={22} color={BRAND} />
            </View>
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Deliver to my address</Text>
              <Text style={styles.optionSub}>
                Share your shipping address. The vendor sets the shipping fee.
              </Text>
            </View>
            <Icon name="chevron-forward" size={18} color={MUTED} />
          </Pressable>

          <Pressable onPress={onCancel} style={styles.cancelBtn} accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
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
  title: { fontSize: 18, fontWeight: '800', color: BRAND },
  hint: {
    marginTop: 6,
    marginBottom: 14,
    fontSize: 14,
    lineHeight: 20,
    color: BLACK,
    fontWeight: '600',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#D7E8E2',
    backgroundColor: '#F3F8F6',
    borderRadius: CARD_RADIUS,
    paddingVertical: 14,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  optionPressed: { opacity: 0.88 },
  optionIcon: {
    width: 40,
    height: 40,
    borderRadius: CARD_RADIUS,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCopy: { flex: 1, minWidth: 0 },
  optionTitle: { fontSize: 15, fontWeight: '800', color: BLACK },
  optionSub: { marginTop: 4, fontSize: 13, lineHeight: 18, color: MUTED, fontWeight: '500' },
  cancelBtn: {
    marginTop: 4,
    height: 44,
    borderRadius: CARD_RADIUS,
    borderWidth: 1,
    borderColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  cancelText: { fontSize: 15, fontWeight: '700', color: BRAND },
});
