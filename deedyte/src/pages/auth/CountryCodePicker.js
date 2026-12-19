import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { countryOptions, DEFAULT_COUNTRY } from '../../auth/phone';
import { AUTH } from './theme';

export default function CountryCodePicker({ country, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const options = useMemo(() => countryOptions(), []);
  const selected = options.find((item) => item.country === country) || options[0];
  const filtered = options.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return item.country.toLowerCase().includes(q) || item.callingCode.includes(q);
  });

  return (
    <>
      <TouchableOpacity
        style={styles.button}
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Country code"
      >
        <Text style={styles.buttonText}>{selected?.callingCode || '+234'}</Text>
      </TouchableOpacity>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.modal}>
          <Text style={styles.title}>Country code</Text>
          <TextInput
            style={styles.search}
            placeholder="Search country or code"
            placeholderTextColor={AUTH.textMuted}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
          />
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.country}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                style={styles.row}
                onPress={() => {
                  onChange(item.country);
                  setOpen(false);
                  setQuery('');
                }}
              >
                <Text style={styles.rowCountry}>{item.country === DEFAULT_COUNTRY ? 'Nigeria' : item.country}</Text>
                <Text style={styles.rowCode}>{item.callingCode}</Text>
              </Pressable>
            )}
          />
          <TouchableOpacity style={styles.close} onPress={() => setOpen(false)}>
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 52,
    minWidth: 78,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    backgroundColor: AUTH.inputBg,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '700',
    color: AUTH.text,
  },
  modal: {
    flex: 1,
    backgroundColor: AUTH.bg,
    paddingTop: 56,
    paddingHorizontal: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: AUTH.text,
    marginBottom: 12,
  },
  search: {
    height: 48,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.border,
    paddingHorizontal: 14,
    marginBottom: 12,
    color: AUTH.text,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: AUTH.border,
  },
  rowCountry: {
    fontSize: 16,
    color: AUTH.text,
  },
  rowCode: {
    fontSize: 16,
    fontWeight: '700',
    color: AUTH.text,
  },
  close: {
    marginVertical: 16,
    alignItems: 'center',
  },
  closeText: {
    color: AUTH.link,
    fontWeight: '700',
    fontSize: 16,
  },
});
