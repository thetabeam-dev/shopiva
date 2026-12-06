import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';

const BRAND = '#00926E';

function splitProductTypes(value) {
  return String(value ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

/**
 * Info icon that opens a readable list of the product types in a category.
 * Pass `onOpen` when already inside a Modal (iOS cannot nest Modals reliably);
 * the parent should render {@link CategoryKnowMoreSheet} in an overlay.
 *
 * @param {{
 *   label: string;
 *   productTypes?: string;
 *   onOpen?: (payload: { label: string; types: string[] }) => void;
 * }} props
 */
export default function CategoryKnowMore({ label, productTypes, onOpen }) {
  const [open, setOpen] = useState(false);
  const types = useMemo(() => splitProductTypes(productTypes), [productTypes]);
  if (!types.length) return null;

  return (
    <>
      <Pressable
        hitSlop={10}
        onPress={() => {
          if (onOpen) {
            onOpen({ label: String(label ?? ''), types });
            return;
          }
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Product types in ${label}`}
      >
        <Icon name="information-circle-outline" size={18} color="#6B7280" />
      </Pressable>
      {onOpen ? null : (
        <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <CategoryKnowMoreSheet
            label={label}
            types={types}
            onClose={() => setOpen(false)}
          />
        </Modal>
      )}
    </>
  );
}

/**
 * Sheet body for product-type details. Safe to render as an overlay inside another Modal.
 * @param {{ label: string; types: string[]; onClose: () => void }} props
 */
export function CategoryKnowMoreSheet({ label, types, onClose }) {
  const list = Array.isArray(types) ? types : [];
  return (
    <View style={styles.root}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.card}>
        <Text style={styles.title}>{label}</Text>
        <Text style={styles.subtitle}>
          {list.length} product {list.length === 1 ? 'type' : 'types'} in this category
        </Text>
        <ScrollView style={styles.list} showsVerticalScrollIndicator>
          {list.map(type => (
            <View key={type} style={styles.row}>
              <View style={styles.dot} />
              <Text style={styles.type}>{type}</Text>
            </View>
          ))}
        </ScrollView>
        <Pressable style={styles.close} onPress={onClose}>
          <Text style={styles.closeText}>Got it</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 7,
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 10,
    maxHeight: '78%',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  subtitle: {
    marginTop: 4,
    marginBottom: 12,
    fontSize: 13,
    color: '#6B7280',
  },
  list: {
    flexGrow: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 7,
    marginRight: 10,
    backgroundColor: BRAND,
  },
  type: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    color: '#111827',
  },
  close: {
    alignSelf: 'flex-end',
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  closeText: {
    fontSize: 15,
    fontWeight: '700',
    color: BRAND,
  },
});
