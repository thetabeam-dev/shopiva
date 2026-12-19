import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkWhatsAppPhone, sendWhatsAppOtp } from '../../api/auth';
import { DEFAULT_COUNTRY, normalizePhone } from '../../auth/phone';
import CountryCodePicker from './CountryCodePicker';
import AuthRoleLabel from './AuthRoleLabel';
import { AUTH } from './theme';

export default function WhatsAppPhoneScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const mode = route?.params?.mode === 'otp' ? 'otp' : 'whatsapp';
  const intent = route?.params?.intent === 'signup' ? 'signup' : 'login';
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState('');
  const normalized = normalizePhone(phone, country);

  const onContinue = useCallback(async () => {
    if (!normalized) {
      Alert.alert('Phone', 'Enter a valid international phone number.');
      return;
    }
    setSubmitting(true);
    setStatus('');
    try {
      const checked = await checkWhatsAppPhone(normalized.e164);
      if (!checked.ok) {
        Alert.alert('Phone', checked.message || 'Enter a valid international phone number.');
        return;
      }
      setStatus(checked.message || 'WhatsApp eligibility is confirmed when the verification message is accepted.');
      const sent = await sendWhatsAppOtp(normalized.e164);
      if (!sent.ok) {
        Alert.alert('WhatsApp', sent.message || 'The verification code could not be sent.');
        return;
      }
      navigation.navigate('WhatsAppOtp', {
        phone: sent.phone_number || normalized.e164,
        verificationId: sent.verification_id,
        expiresAt: sent.expires_at,
        resendAvailableAt: sent.resend_available_at,
        allowSkip: route?.params?.allowSkip,
        intentRole: route?.params?.intentRole,
        intent,
      });
    } catch (e) {
      Alert.alert('Network error', e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }, [intent, navigation, normalized, route?.params?.allowSkip, route?.params?.intentRole]);

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableOpacity style={styles.backHit} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back">
        <Icon name="arrow-back" size={26} color="#000000" />
      </TouchableOpacity>
      <AuthRoleLabel role={route?.params?.intentRole} />
      <Text style={styles.title}>{intent === 'signup' ? 'Sign up with OTP' : 'Login with OTP'}</Text>
      <Text style={styles.subtitle}>
        Enter your WhatsApp number. We will send a verification code before continuing.
      </Text>
      <Text style={styles.label}>Phone number</Text>
      <View style={styles.phoneRow}>
        <CountryCodePicker country={country} onChange={setCountry} disabled={submitting} />
        <TextInput
          style={styles.input}
          placeholder="8012345678"
          placeholderTextColor={AUTH.textMuted}
          keyboardType="phone-pad"
          value={phone}
          onChangeText={setPhone}
          editable={!submitting}
        />
      </View>
      {normalized ? <Text style={styles.hint}>{normalized.e164}</Text> : null}
      {status ? <Text style={styles.status}>{status}</Text> : null}
      <TouchableOpacity
        style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]}
        onPress={onContinue}
        disabled={submitting}
      >
        {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Send code</Text>}
      </TouchableOpacity>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  backHit: { padding: 4, marginBottom: 16, alignSelf: 'flex-start' },
  title: { fontSize: 26, fontWeight: '800', color: AUTH.text, marginBottom: 12 },
  subtitle: { fontSize: 15, color: AUTH.textMuted, lineHeight: 22, marginBottom: 24 },
  label: { fontSize: 14, fontWeight: '600', color: AUTH.text, marginBottom: 8 },
  phoneRow: { flexDirection: 'row', gap: 10 },
  input: {
    flex: 1,
    height: 52,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.border,
    paddingHorizontal: 16,
    fontSize: 16,
    color: AUTH.text,
  },
  hint: { marginTop: 10, color: AUTH.textMuted },
  status: { marginTop: 12, color: AUTH.text, lineHeight: 20 },
  primaryBtn: {
    marginTop: 28,
    backgroundColor: AUTH.primary,
    paddingVertical: 16,
    borderRadius: 7,
    alignItems: 'center',
    minHeight: 54,
    justifyContent: 'center',
  },
  primaryBtnDisabled: { opacity: 0.85 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
});
