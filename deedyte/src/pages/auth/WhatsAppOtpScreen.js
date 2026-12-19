import { useCallback, useEffect, useRef, useState } from 'react';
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
import { sendWhatsAppOtp, verifyWhatsAppOtp } from '../../api/auth';
import { completeAuthAndGoHome } from '../../auth/completeAuth';
import AuthRoleLabel from './AuthRoleLabel';
import { AUTH } from './theme';

const CELL_COUNT = 6;

function secondsUntil(iso) {
  const target = Date.parse(iso || '');
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, Math.ceil((target - Date.now()) / 1000));
}

export default function WhatsAppOtpScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const phone = route.params?.phone ?? '';
  const [verificationId, setVerificationId] = useState(route.params?.verificationId ?? '');
  const [expiresAt, setExpiresAt] = useState(route.params?.expiresAt ?? '');
  const [resendAvailableAt, setResendAvailableAt] = useState(route.params?.resendAvailableAt ?? '');
  const refs = useRef([]);
  const [digits, setDigits] = useState(() => Array(CELL_COUNT).fill(''));
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const expiryLeft = secondsUntil(expiresAt);
  const resendLeft = secondsUntil(resendAvailableAt);
  void nowTick;

  const applyDigits = useCallback((nextDigits) => {
    setDigits(nextDigits);
    const focusAt = Math.min(nextDigits.findIndex((digit) => !digit), CELL_COUNT - 1);
    setTimeout(() => refs.current[focusAt === -1 ? CELL_COUNT - 1 : focusAt]?.focus?.(), 0);
  }, []);

  const setDigitAt = useCallback((index, text) => {
    const cleaned = text.replace(/\D/g, '');
    if (cleaned.length > 1) {
      const next = Array(CELL_COUNT).fill('');
      cleaned.slice(0, CELL_COUNT).split('').forEach((digit, i) => {
        next[i] = digit;
      });
      applyDigits(next);
      return;
    }
    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned.slice(-1);
      return next;
    });
    if (cleaned && index < CELL_COUNT - 1) {
      setTimeout(() => refs.current[index + 1]?.focus?.(), 0);
    }
  }, [applyDigits]);

  const onVerify = useCallback(async () => {
    const code = digits.join('');
    if (code.length !== CELL_COUNT) {
      Alert.alert('Enter code', 'Please enter all 6 digits.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await verifyWhatsAppOtp({
        verificationId,
        phone,
        otp: code,
      });
      if (result.ok && result.token) {
        await completeAuthAndGoHome(result.token, result.user ?? null);
        return;
      }
      if (result.code === 'account_not_found') {
        if (!result.registration_token) {
          Alert.alert('No account', result.message || 'Create an account with this WhatsApp number.');
        }
        navigation.navigate('SignUp', {
          allowSkip: route?.params?.allowSkip,
          intentRole: route?.params?.intentRole,
          verifiedPhone: result.phone_number || phone,
          whatsappRegistrationToken: result.registration_token,
          fname: result.fname,
          lname: result.lname,
        });
        return;
      }
      Alert.alert('Verification failed', result.message || 'Invalid or expired code.');
    } catch (e) {
      Alert.alert('Network error', e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }, [digits, navigation, phone, route?.params?.allowSkip, route?.params?.intentRole, verificationId]);

  const onResend = useCallback(async () => {
    if (resendLeft > 0) return;
    setResending(true);
    try {
      const sent = await sendWhatsAppOtp(phone);
      if (!sent.ok) {
        Alert.alert('Could not resend', sent.message || 'Try again later.');
        return;
      }
      setVerificationId(sent.verification_id);
      setExpiresAt(sent.expires_at);
      setResendAvailableAt(sent.resend_available_at);
      setDigits(Array(CELL_COUNT).fill(''));
    } catch (e) {
      Alert.alert('Network error', e instanceof Error ? e.message : String(e));
    } finally {
      setResending(false);
    }
  }, [phone, resendLeft]);

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { paddingTop: insets.top + 8 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableOpacity style={styles.backHit} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back">
        <Icon name="arrow-back" size={26} color="#000000" />
      </TouchableOpacity>
      <AuthRoleLabel role={route?.params?.intentRole} />
      <Text style={styles.title}>Verify WhatsApp</Text>
      <Text style={styles.subtitle}>
        Enter the 6-digit code sent to <Text style={styles.phoneBold}>{phone}</Text>
      </Text>
      <View style={styles.otpRow}>
        {digits.map((digit, index) => (
          <TextInput
            key={index}
            ref={(ref) => {
              refs.current[index] = ref;
            }}
            style={[styles.otpCell, digit ? styles.otpCellFilled : styles.otpCellEmpty]}
            value={digit}
            keyboardType="number-pad"
            maxLength={index === 0 ? 6 : 1}
            onChangeText={(text) => setDigitAt(index, text)}
            selectTextOnFocus
            editable={!submitting}
            textContentType={index === 0 ? 'oneTimeCode' : 'none'}
          />
        ))}
      </View>
      <Text style={styles.timer}>
        {expiryLeft > 0 ? `Code expires in ${expiryLeft}s` : 'This code has expired. Request a new one.'}
      </Text>
      <Text style={styles.resendRow}>
        Don&apos;t receive OTP?{' '}
        <Text
          style={[styles.resendLink, (resending || resendLeft > 0) && styles.resendDisabled]}
          onPress={resending || resendLeft > 0 ? undefined : onResend}
        >
          {resending ? 'Sending…' : resendLeft > 0 ? `Resend in ${resendLeft}s` : 'Resend code'}
        </Text>
      </Text>
      <TouchableOpacity style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]} onPress={onVerify} disabled={submitting}>
        {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Verify</Text>}
      </TouchableOpacity>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH.bg, paddingHorizontal: 24 },
  backHit: { padding: 4, marginBottom: 16, alignSelf: 'flex-start' },
  title: { fontSize: 26, fontWeight: '800', color: AUTH.text, marginBottom: 12 },
  subtitle: { fontSize: 15, color: AUTH.textMuted, lineHeight: 22, marginBottom: 28 },
  phoneBold: { fontWeight: '700', color: AUTH.text },
  otpRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18 },
  otpCell: {
    width: 44,
    height: 52,
    borderRadius: 7,
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '700',
    color: AUTH.text,
  },
  otpCellEmpty: { backgroundColor: AUTH.otpEmpty },
  otpCellFilled: { backgroundColor: '#F5F5F5', borderWidth: 1, borderColor: AUTH.border },
  timer: { textAlign: 'center', color: AUTH.textMuted, marginBottom: 12 },
  resendRow: { textAlign: 'center', fontSize: 15, color: AUTH.text, marginBottom: 28 },
  resendLink: { color: AUTH.link, fontWeight: '700' },
  resendDisabled: { opacity: 0.5 },
  primaryBtn: {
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
