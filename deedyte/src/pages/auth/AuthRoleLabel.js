import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../hooks/useAuth';
import { AUTH } from './theme';

export function resolveAuthRole(role, fallback) {
  if (role === 'vendor' || role === 'customer') return role;
  if (fallback === 'vendor' || fallback === 'customer') return fallback;
  return null;
}

export default function AuthRoleLabel({ role }) {
  const { activeRole } = useAuth();
  const resolved = resolveAuthRole(role, activeRole);
  if (!resolved) return null;
  return (
    <View style={styles.wrap} accessibilityRole="text" accessibilityLabel={`Role ${resolved}`}>
      <Text style={styles.text}>{resolved === 'vendor' ? 'Vendor' : 'Customer'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'center',
    marginBottom: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#F3F7F5',
    borderWidth: 1,
    borderColor: AUTH.primary,
  },
  text: {
    fontSize: 14,
    fontWeight: '700',
    color: AUTH.primary,
  },
});
