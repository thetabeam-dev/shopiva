import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useProfile } from '../context/ProfileContext';
import { linkWhatsAppOtp, sendWhatsAppOtp } from '../api/auth';
import { DEFAULT_COUNTRY, normalizePhone } from '../auth/phone';
import { MUTED, settingsFormStyles as s } from './settingsFields';

export default function SettingsWhatsappScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useProfile();
  const [whatsapp, setWhatsapp] = useState('');
  const [otp, setOtp] = useState('');
  const [verificationId, setVerificationId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user?.whatsapp_number) {
      setWhatsapp(user.whatsapp_number);
    } else if (user?.phone != null) {
      setWhatsapp(user.phone);
    }
  }, [user?.id, user?.phone, user?.whatsapp_number]);

  const onSend = useCallback(async () => {
    const normalized = normalizePhone(whatsapp, DEFAULT_COUNTRY);
    if (!normalized) {
      Alert.alert('Phone', 'Enter a valid international phone number.');
      return;
    }
    setSaving(true);
    try {
      const sent = await sendWhatsAppOtp(normalized.e164, 'link');
      if (!sent.ok) {
        Alert.alert('Could not send', sent.message || 'Try again.');
        return;
      }
      setVerificationId(sent.verification_id);
      setWhatsapp(sent.phone_number || normalized.e164);
      Alert.alert('Code sent', 'Enter the 6-digit code from WhatsApp to link this number.');
    } finally {
      setSaving(false);
    }
  }, [whatsapp]);

  const onLink = useCallback(async () => {
    if (!verificationId || otp.trim().length !== 6) {
      Alert.alert('Enter code', 'Enter the 6-digit WhatsApp code.');
      return;
    }
    setSaving(true);
    try {
      const linked = await linkWhatsAppOtp({
        verificationId,
        phone: whatsapp,
        otp: otp.trim(),
      });
      if (linked.ok) {
        Alert.alert('Linked', 'Your WhatsApp number is verified on this account.');
      } else {
        Alert.alert('Could not link', linked.message || 'Try again.');
      }
    } finally {
      setSaving(false);
    }
  }, [otp, verificationId, whatsapp]);

  return (
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}>
      <ScrollView
        style={s.scroll}
        contentContainerStyle={[
          s.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.intro}>
          Verify ownership with a WhatsApp code before this number is linked to your account.
        </Text>

        <View style={s.card}>
          <Field label="WhatsApp number">
            <TextInput
              value={whatsapp}
              onChangeText={setWhatsapp}
              placeholder="+2348012345678"
              placeholderTextColor={MUTED}
              style={s.input}
              keyboardType="phone-pad"
            />
          </Field>
          {verificationId ? (
            <Field label="WhatsApp code">
              <TextInput
                value={otp}
                onChangeText={setOtp}
                placeholder="123456"
                placeholderTextColor={MUTED}
                style={s.input}
                keyboardType="number-pad"
                maxLength={6}
              />
            </Field>
          ) : null}
        </View>

        <Pressable
          style={({ pressed }) => [s.saveBtn, pressed && s.saveBtnPressed, saving && { opacity: 0.65 }]}
          onPress={() => {
            (verificationId ? onLink() : onSend()).catch(() => {});
          }}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={s.saveBtnText}>{verificationId ? 'Verify and link' : 'Send WhatsApp code'}</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, children }) {
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}
