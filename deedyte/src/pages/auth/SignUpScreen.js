import { useCallback, useRef, useState } from 'react';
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
import { useAuth } from '../../hooks/useAuth';
import { registerAccount } from '../../api/auth';
import { completeAuthAndGoHome } from '../../auth/completeAuth';
import { runOAuthInPopup } from '../../auth/oauthInApp';
import { DEFAULT_COUNTRY, nigerianSubscriber, normalizePhone } from '../../auth/phone';
import CountryCodePicker from './CountryCodePicker';
import AuthRoleLabel from './AuthRoleLabel';
import { AUTH } from './theme';

export default function SignUpScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { enterGuestMode } = useAuth();
  const allowSkip = route?.params?.allowSkip !== false;
  const scrollRef = useRef(null);
  const passwordOffsetY = useRef(0);
  const [firstName, setFirstName] = useState(() => String(route?.params?.fname ?? '').trim());
  const [lastName, setLastName] = useState(() => {
    const last = String(route?.params?.lname ?? '').trim();
    if (last) return last;
    return route?.params?.whatsappRegistrationToken ? String(route?.params?.fname ?? '').trim() : '';
  });
  const verifiedPhone = route?.params?.verifiedPhone;
  const whatsappRegistrationToken = route?.params?.whatsappRegistrationToken;
  const namesFromWhatsApp = Boolean(
    whatsappRegistrationToken && String(route?.params?.fname ?? '').trim(),
  );
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState(() => nigerianSubscriber(verifiedPhone) || String(verifiedPhone ?? '').replace(/\D/g, ''));
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const firstNameOk = firstName.trim().length >= 2;
  const lastNameOk = lastName.trim().length >= 2;
  const normalizedPhone = verifiedPhone
    ? normalizePhone(verifiedPhone)
    : normalizePhone(phone, country);

  const goLogin = useCallback(
    () => navigation.navigate('AuthMethod', { allowSkip, intentRole: route?.params?.intentRole, intent: 'login' }),
    [navigation, allowSkip, route?.params?.intentRole],
  );

  const onSocial = useCallback(
    async (provider) => {
      setOauthBusy(true);
      try {
        const out = await runOAuthInPopup(provider);
        if (!out.ok) {
          if (out.external) return;
          if (out.cancelled) return;
          if (out.message) Alert.alert('Sign up', out.message);
          return;
        }
        await completeAuthAndGoHome(out.token, out.user ?? null, { fromSignup: true });
      } catch (e) {
        Alert.alert('Sign up', e instanceof Error ? e.message : String(e));
      } finally {
        setOauthBusy(false);
      }
    },
    [],
  );

  const onCreateAccount = useCallback(async () => {
    const fname = firstName.trim();
    const lname = lastName.trim();
    const pwd = password;
    if (!pwd || (!namesFromWhatsApp && (!fname || !lname))) {
      Alert.alert(
        'Missing fields',
        namesFromWhatsApp
          ? 'Enter a password to finish creating your account.'
          : 'Fill in first name, last name, WhatsApp number, and password.',
      );
      return;
    }
    if (!namesFromWhatsApp && (fname.length < 2 || lname.length < 2)) {
      Alert.alert('Name', 'First and last name must be at least 2 characters.');
      return;
    }
    if (!normalizedPhone || normalizedPhone.country !== 'NG') {
      Alert.alert('WhatsApp number', 'Enter a valid Nigerian WhatsApp number.');
      return;
    }
    if (pwd.length < 6) {
      Alert.alert('Password', 'Use at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerAccount({
        fname,
        lname: lname || fname,
        password: pwd,
        phone: verifiedPhone || normalizedPhone.e164,
        whatsappRegistrationToken,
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
  }, [navigation, firstName, lastName, password, verifiedPhone, whatsappRegistrationToken, normalizedPhone, namesFromWhatsApp]);

  const onSkipAuth = useCallback(async () => {
    try {
      await enterGuestMode();
    } catch (e) {
      Alert.alert('Skip sign-up', e instanceof Error ? e.message : String(e));
    }
  }, [enterGuestMode]);

  const scrollPasswordIntoView = useCallback(() => {
    const y = Math.max(0, passwordOffsetY.current - 20);
    const run = () => scrollRef.current?.scrollTo({ y, animated: true });
    // Wait for the keyboard animation so the field lands above it.
    setTimeout(run, Platform.OS === 'ios' ? 80 : 120);
  }, []);

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { paddingTop: insets.top + 12 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 12 : 0}
    >
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: Math.max(insets.bottom, 16) + 160 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.logoBlock}>
          <View style={styles.logoMark}>
            <Image
              source={require('../../assets/Deedyte.png')}
              style={{ height: 50, width: 50 }}
            />
            {/* <Icon name="triangle" size={36} color="#C62828" /> */}
          </View>
          <Text style={styles.brand}>Deedyte</Text>
        </View>
        <AuthRoleLabel role={route?.params?.intentRole} />
        <Text style={styles.screenTitle}>Sign up</Text>

        {/* <TouchableOpacity
          style={[styles.socialBtn, oauthBusy && styles.socialBtnBusy]}
          onPress={() => onSocial('google')}
          activeOpacity={0.85}
          disabled={oauthBusy}
        >
          <Icon name="logo-google" size={22} color="#000000" />
          <Text style={styles.socialBtnText}>Continue with Google</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.socialBtn, oauthBusy && styles.socialBtnBusy]}
          onPress={() => onSocial('facebook')}
          activeOpacity={0.85}
          disabled={oauthBusy}
        >
          <Icon name="logo-facebook" size={22} color="#000000" />
          <Text style={styles.socialBtnText}>Continue with Facebook</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.socialBtn, oauthBusy && styles.socialBtnBusy]}
          onPress={() => onSocial('apple')}
          activeOpacity={0.85}
          disabled={oauthBusy}
        >
          <Icon name="logo-apple" size={24} color="#000000" />
          <Text style={styles.socialBtnText}>Continue with Apple</Text>
        </TouchableOpacity> */}

        {namesFromWhatsApp ? (
          <Text style={styles.whatsappNameHint}>
            Name from WhatsApp: {firstName} {lastName}
          </Text>
        ) : null}

        <View style={styles.nameRow}>
          <View style={styles.nameCol}>
            <Text style={[styles.label, styles.nameLabel]}>First name</Text>
            <View style={styles.inputWrap}>
              <TextInput
                style={styles.input}
                placeholder="First name"
                placeholderTextColor={AUTH.textMuted}
                value={firstName}
                onChangeText={setFirstName}
                autoCapitalize="words"
                editable={!submitting && !oauthBusy && !namesFromWhatsApp}
              />
              {firstNameOk ? (
                <View style={styles.checkCircle}>
                  <Icon name="checkmark" size={18} color="#000000" />
                </View>
              ) : null}
            </View>
          </View>
          <View style={styles.nameCol}>
            <Text style={[styles.label, styles.nameLabel]}>Last name</Text>
            <View style={styles.inputWrap}>
              <TextInput
                style={styles.input}
                placeholder="Last name"
                placeholderTextColor={AUTH.textMuted}
                value={lastName}
                onChangeText={setLastName}
                autoCapitalize="words"
                editable={!submitting && !oauthBusy && !namesFromWhatsApp}
              />
              {lastNameOk ? (
                <View style={styles.checkCircle}>
                  <Icon name="checkmark" size={18} color="#000000" />
                </View>
              ) : null}
            </View>
          </View>
        </View>

        <Text style={styles.label}>WhatsApp number</Text>
        <View style={styles.phoneRow}>
          <CountryCodePicker
            country={country}
            onChange={setCountry}
            disabled={submitting || oauthBusy || Boolean(verifiedPhone)}
          />
          <View style={[styles.inputWrap, styles.phoneInputWrap]}>
            <TextInput
              style={styles.input}
              placeholder="8012345678"
              placeholderTextColor={AUTH.textMuted}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
              editable={!submitting && !oauthBusy && !verifiedPhone}
            />
          </View>
        </View>

        <View
          onLayout={(e) => {
            passwordOffsetY.current = e.nativeEvent.layout.y;
          }}
        >
          <Text style={styles.label}>Password</Text>
          <View style={styles.inputWrap}>
            <TextInput
              style={styles.input}
              placeholder="Enter Your Password"
              placeholderTextColor={AUTH.textMuted}
              secureTextEntry={!showPassword}
              value={password}
              onChangeText={setPassword}
              editable={!submitting && !oauthBusy}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              onFocus={scrollPasswordIntoView}
            />
            <TouchableOpacity
              style={styles.eyeBtn}
              onPress={() => setShowPassword((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              disabled={submitting || oauthBusy}
            >
              <Icon
                name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                size={22}
                color={AUTH.textMuted}
              />
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.primaryBtn, (submitting || oauthBusy) && styles.primaryBtnDisabled]}
          onPress={onCreateAccount}
          activeOpacity={0.9}
          disabled={submitting || oauthBusy}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryBtnText}>Create Account</Text>
          )}
        </TouchableOpacity>

        {allowSkip ? (
          <TouchableOpacity
            style={[styles.skipBtn, (submitting || oauthBusy) && styles.skipBtnDisabled]}
            onPress={onSkipAuth}
            activeOpacity={0.9}
            disabled={submitting || oauthBusy}
          >
            <Text style={styles.skipBtnText}>Skip for now</Text>
          </TouchableOpacity>
        ) : null}

        <Text style={styles.footer}>
          Already Have An Account?{' '}
          <Text style={styles.footerLink} onPress={goLogin}>
            Please Login.
          </Text>
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: AUTH.bg,
  },
  scroll: {
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  logoBlock: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoMark: {
    marginBottom: 8,
  },
  brand: {
    fontSize: 28,
    fontWeight: '800',
    color: AUTH.text,
    letterSpacing: -0.5,
  },
  screenTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: AUTH.text,
    marginBottom: 8,
  },
  socialBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.socialBorder,
    marginBottom: 12,
    gap: 10,
  },
  socialBtnBusy: {
    opacity: 0.55,
  },
  socialBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: AUTH.text,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: AUTH.text,
    marginBottom: 8,
    marginTop: 18,
  },
  whatsappNameHint: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: '600',
    color: AUTH.text,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 18,
  },
  nameCol: {
    flex: 1,
  },
  nameLabel: {
    marginTop: 0,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dialCode: {
    height: 52,
    paddingHorizontal: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.border,
    backgroundColor: AUTH.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialCodeText: {
    fontSize: 16,
    fontWeight: '700',
    color: AUTH.text,
  },
  phoneInputWrap: {
    flex: 1,
  },
  inputWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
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
  eyeBtn: {
    position: 'absolute',
    right: 12,
    height: 44,
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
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
  primaryBtnDisabled: {
    opacity: 0.85,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  whatsappBtn: {
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.socialBorder,
  },
  whatsappBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: AUTH.text,
  },
  skipBtn: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: AUTH.border,
    backgroundColor: '#FFFFFF',
    paddingVertical: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtnDisabled: {
    opacity: 0.65,
  },
  skipBtnText: {
    color: AUTH.text,
    fontSize: 15,
    fontWeight: '600',
  },
  footer: {
    marginTop: 28,
    textAlign: 'center',
    fontSize: 15,
    color: AUTH.text,
    lineHeight: 22,
  },
  footerLink: {
    color: AUTH.link,
    fontWeight: '700',
  },
});
