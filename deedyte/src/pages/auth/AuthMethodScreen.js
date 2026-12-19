import { useCallback } from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../hooks/useAuth';
import AuthRoleLabel from './AuthRoleLabel';
import { AUTH } from './theme';

export default function AuthMethodScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { enterGuestMode } = useAuth();
  const intent = route?.params?.intent === 'login' ? 'login' : 'signup';
  const allowSkip = route?.params?.allowSkip !== false;
  const role = route?.params?.intentRole;
  const isLogin = intent === 'login';

  const openOtp = useCallback(() => {
    navigation.navigate('WhatsAppPhone', {
      mode: 'otp',
      intent,
      allowSkip,
      intentRole: role,
    });
  }, [allowSkip, intent, navigation, role]);

  const openWhatsAppNumber = useCallback(() => {
    navigation.navigate(isLogin ? 'Login' : 'SignUp', {
      allowSkip,
      intentRole: role,
    });
  }, [allowSkip, isLogin, navigation, role]);

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }]}
    >
      {navigation.canGoBack() ? (
        <TouchableOpacity style={styles.backHit} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back">
          <Icon name="arrow-back" size={26} color="#000000" />
        </TouchableOpacity>
      ) : null}
      <View style={styles.logoBlock}>
        <Image source={require('../../assets/Deedyte.png')} style={{ height: 50, width: 50 }} />
        <Text style={styles.brand}>Deedyte</Text>
      </View>
      <AuthRoleLabel role={role} />
      <Text style={styles.title}>{isLogin ? 'Log in' : 'Sign up'}</Text>
      <Text style={styles.subtitle}>
        {isLogin
          ? 'Choose how you want to log in.'
          : 'Choose how you want to create your account.'}
      </Text>

      <TouchableOpacity style={styles.methodBtn} onPress={openOtp}>
        <Icon name="keypad-outline" size={22} color={AUTH.text} />
        <Text style={styles.methodText}>{isLogin ? 'Login with OTP' : 'Sign up with OTP'}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.methodBtn} onPress={openWhatsAppNumber}>
        <Icon name="logo-whatsapp" size={22} color="#128C7E" />
        <Text style={styles.methodText}>
          {isLogin ? 'Login with WhatsApp number' : 'Sign up with WhatsApp number'}
        </Text>
      </TouchableOpacity>

      {allowSkip ? (
        <TouchableOpacity style={styles.skipBtn} onPress={() => enterGuestMode()}>
          <Text style={styles.skipBtnText}>Skip for now</Text>
        </TouchableOpacity>
      ) : null}

      <Text style={styles.footer}>
        {isLogin ? "Don't Have Account? " : 'Already Have An Account? '}
        <Text
          style={styles.footerLink}
          onPress={() => navigation.navigate('AuthMethod', {
            allowSkip,
            intentRole: role,
            intent: isLogin ? 'signup' : 'login',
          })}
        >
          {isLogin ? 'Please Sign up.' : 'Please Login.'}
        </Text>
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: AUTH.bg },
  scroll: { paddingHorizontal: 24 },
  backHit: { padding: 4, marginBottom: 12, alignSelf: 'flex-start' },
  logoBlock: { alignItems: 'center', marginBottom: 28 },
  brand: { fontSize: 28, fontWeight: '800', color: AUTH.text, letterSpacing: -0.5, marginTop: 8 },
  title: { fontSize: 26, fontWeight: '800', color: AUTH.text, marginBottom: 8 },
  subtitle: { fontSize: 15, color: AUTH.textMuted, marginBottom: 20 },
  methodBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AUTH.socialBorder,
    marginBottom: 12,
  },
  methodText: { fontSize: 16, fontWeight: '700', color: AUTH.text },
  skipBtn: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: AUTH.border,
    paddingVertical: 14,
    borderRadius: 7,
    alignItems: 'center',
  },
  skipBtnText: { color: AUTH.text, fontSize: 15, fontWeight: '600' },
  footer: { marginTop: 28, textAlign: 'center', fontSize: 15, color: AUTH.text, lineHeight: 22 },
  footerLink: { color: AUTH.link, fontWeight: '700' },
});
