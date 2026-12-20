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
import { registerAccount } from '../../api/auth';
import { completeAuthAndGoHome } from '../../auth/completeAuth';
import AuthRoleLabel from './AuthRoleLabel';
import { AUTH } from './theme';

export default function WhatsAppRegisterScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const registrationToken = String(route?.params?.whatsappRegistrationToken ?? '').trim();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const onCreateAccount = useCallback(async () => {
    const fname = firstName.trim();
    const lname = lastName.trim();
    if (!fname || !lname) {
      Alert.alert('Missing fields', 'Enter your first name and last name.');
      return;
    }
    if (!registrationToken) {
      Alert.alert('Verification expired', 'Verify your WhatsApp number again.');
      navigation.navigate('WhatsAppPhone', {
        allowSkip: route?.params?.allowSkip,
        intentRole: route?.params?.intentRole,
        intent: 'signup',
        mode: 'otp',
      });
      return;
    }
    setSubmitting(true);
    try {
      const result = await registerAccount({
        fname,
        lname,
        whatsappRegistrationToken: registrationToken,
      });
      if (!result.ok) {
        Alert.alert('Sign up failed', result.message || 'Try again.');
        return;
      }
      if ('token' in result && result.token) {
        await completeAuthAndGoHome(result.token, result.user ?? null, { fromSignup: true });
        return;
      }
      Alert.alert('Sign up failed', result.message || 'Try again.');
    } catch (e) {
      Alert.alert('Network error', e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }, [firstName, lastName, navigation, registrationToken, route?.params?.allowSkip, route?.params?.intentRole]);

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { paddingTop: insets.top + 8 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableOpacity style={styles.backHit} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back">
        <Icon name="arrow-back" size={26} color="#000000" />
      </TouchableOpacity>
      <AuthRoleLabel role={route?.params?.intentRole} />
      <Text style={styles.title}>Your name</Text>
      <Text style={styles.subtitle}>
        Your WhatsApp number is verified. Enter your first name and last name to create your account.
      </Text>
      <Text style={styles.label}>First name</Text>
      <TextInput
        style={styles.input}
        placeholder="First name"
        placeholderTextColor={AUTH.textMuted}
        value={firstName}
        onChangeText={setFirstName}
        autoCapitalize="words"
        editable={!submitting}
      />
      <Text style={styles.label}>Last name</Text>
      <TextInput
        style={styles.input}
        placeholder="Last name"
        placeholderTextColor={AUTH.textMuted}
        value={lastName}
        onChangeText={setLastName}
        autoCapitalize="words"
        editable={!submitting}
      />
      <TouchableOpacity style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]} onPress={onCreateAccount} disabled={submitting}>
        {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Create Account</Text>}
      </TouchableOpacity>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  backHit: { padding: 4, marginBottom: 16, alignSelf: 'flex-start' },
  title: { fontSize: 26, fontWeight: '800', color: AUTH.text, marginBottom: 12 },
  subtitle: { fontSize: 15, color: AUTH.textMuted, lineHeight: 22, marginBottom: 12 },
  label: { fontSize: 14, fontWeight: '600', color: AUTH.text, marginBottom: 8, marginTop: 18 },
  input: {
    height: 52,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.border,
    paddingHorizontal: 18,
    fontSize: 16,
    color: AUTH.text,
    backgroundColor: AUTH.inputBg,
  },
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
