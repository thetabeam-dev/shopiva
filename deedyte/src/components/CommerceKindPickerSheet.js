import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COMMERCE_KIND_OPTIONS } from '../utils/commerceKind';

const BRAND = '#00926E';

/**
 * Bottom sheet to pick Edibles vs Non-edibles (customer marketplace mode).
 * @param {{
 *   visible: boolean;
 *   selected: 'edible' | 'non_edible';
 *   onClose: () => void;
 *   onSelect: (kind: 'edible' | 'non_edible') => void;
 * }} props
 */
export default function CommerceKindPickerSheet({ visible, selected, onClose, onSelect }) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Select Option</Text>

          <View style={styles.options}>
            {COMMERCE_KIND_OPTIONS.map((option) => {
              const active = selected === option.key;
              return (
                <Pressable
                  key={option.key}
                  style={[styles.optionCard, active && styles.optionCardSelected]}
                  onPress={() => {
                    onSelect(option.key);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={option.label}
                >
                  <View style={[styles.optionIconWrap, active && styles.optionIconWrapSelected]}>
                    <Icon name={option.icon} size={24} color={active ? BRAND : '#6B7280'} />
                  </View>
                  <View style={styles.optionCopy}>
                    <Text style={[styles.optionTitle, active && styles.optionTitleSelected]}>
                      {option.label}
                    </Text>
                    <Text style={styles.optionDesc}>{option.description}</Text>
                  </View>
                  <View style={[styles.radio, active && styles.radioSelected]}>
                    {active ? <View style={styles.radioDot} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            style={styles.cancelBtn}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 16,
    textAlign: 'center',
  },
  options: {
    gap: 12,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    paddingVertical: 16,
    paddingHorizontal: 14,
  },
  optionCardSelected: {
    borderColor: BRAND,
    backgroundColor: '#F0FAF6',
  },
  optionIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    marginRight: 12,
  },
  optionIconWrapSelected: {
    backgroundColor: '#E8F6F1',
  },
  optionCopy: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  optionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111111',
    textAlign: 'left',
  },
  optionTitleSelected: {
    color: BRAND,
  },
  optionDesc: {
    marginTop: 3,
    fontSize: 13,
    lineHeight: 18,
    color: '#6B7280',
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  radioSelected: {
    borderColor: BRAND,
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: BRAND,
  },
  cancelBtn: {
    marginTop: 16,
    height: 52,
    borderRadius: 7,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111111',
    textAlign: 'center',
  },
});
