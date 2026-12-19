import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { loginWithPassword } from '../../api/auth';
import { completeAuthAndGoHome } from '../../auth/completeAuth';
import AuthRoleLabel from './AuthRoleLabel';
import { AUTH } from './theme';

export default function EmailLoginScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const allowSkip = route?.params?.allowSkip !== false;
  const role = route?.params?.intentRole;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const goSignUp = useCallback(
    () => navigation.navigate('SignUp', { allowSkip, intentRole: role }),
    [navigation, allowSkip, role],
  );

  const onLogin = useCallback(async () => {
    const login = email.trim();
    const pwd = password;
    if (!login || !pwd) {
      Alert.alert('Missing fields', 'Enter email and password.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login)) {
      Alert.alert('Email', 'Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await loginWithPassword(login, pwd);
      if (result.ok && result.token) {
        await completeAuthAndGoHome(result.token, result.user ?? null);
        return;
      }
      if (result.needsVerification && result.email) {
        navigation.navigate('VerifyCode', {
          email: result.email,
          flow: 'login',
        });
        return;
      }
      Alert.alert('Could not log in', result.message || 'Check your credentials and try again.');
    } catch (e) {
      Alert.alert('Network error', e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }, [navigation, email, password]);

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { paddingTop: insets.top + 12 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={styles.backHit}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Icon name="arrow-back" size={26} color="#000000" />
        </TouchableOpacity>
        <View style={styles.logoBlock}>
          <Image source={require('../../assets/Deedyte.png')} style={{ height: 50, width: 50 }} />
          <Text style={styles.brand}>Deedyte</Text>
        </View>
        <AuthRoleLabel role={role} />
        <Text style={styles.title}>Continue with Email</Text>

        <Text style={styles.label}>Email</Text>
        <View style={styles.inputWrap}>
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor={AUTH.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            editable={!submitting}
          />
          {emailLooksValid ? (
            <View style={styles.checkCircle}>
              <Icon name="checkmark" size={18} color="#000000" />
            </View>
          ) : null}
        </View>

        <Text style={styles.label}>Password</Text>
        <View style={styles.inputWrap}>
          <TextInput
            style={styles.input}
            placeholder="Enter Your Password"
            placeholderTextColor={AUTH.textMuted}
            secureTextEntry={!showPassword}
            value={password}
            onChangeText={setPassword}
            editable={!submitting}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
          />
          <TouchableOpacity
            style={styles.eyeBtn}
            onPress={() => setShowPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
          >
            <Icon name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={22} color={AUTH.textMuted} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]}
          onPress={onLogin}
          disabled={submitting}
        >
          {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Log in</Text>}
        </TouchableOpacity>

        <Text style={styles.footer}>
          Don&apos;t Have Account?{' '}
          <Text style={styles.footerLink} onPress={goSignUp}>
            Please Sign up.
          </Text>
        </Text>
        <Text style={styles.footer}>
          Forgot My Password?{' '}
          <Text style={styles.footerLink} onPress={() => navigation.navigate('PasswordRecovery')}>
            Reset Password Here.
          </Text>
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH.bg },
  scroll: { paddingHorizontal: 24, paddingTop: 8 },
  backHit: { padding: 4, marginBottom: 8, alignSelf: 'flex-start' },
  logoBlock: { alignItems: 'center', marginBottom: 18 },
  brand: { fontSize: 28, fontWeight: '800', color: AUTH.text, letterSpacing: -0.5, marginTop: 8 },
  title: { fontSize: 22, fontWeight: '800', color: AUTH.text, marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '600', color: AUTH.text, marginBottom: 8, marginTop: 18 },
  inputWrap: { position: 'relative', justifyContent: 'center' },
  input: {
    height: 52,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.border,
    paddingHorizontal: 18,
    paddingRight: 48,
    fontSize: 16,
    color: AUTH.text,
    backgroundColor: AUTH.inputBg,
  },
  checkCircle: {
    position: 'absolute',
    right: 12,
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: AUTH.successCheck,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeBtn: { position: 'absolute', right: 12, height: 44, width: 36, alignItems: 'center', justifyContent: 'center' },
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
  footer: { marginTop: 28, textAlign: 'center', fontSize: 15, color: AUTH.text, lineHeight: 22 },
  footerLink: { color: AUTH.link, fontWeight: '700' },
});
