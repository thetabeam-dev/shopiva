import { useMemo } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { formatNaira } from '../utils/formatNaira';

const BRAND = '#00926E';
const BRAND_DARK = '#007A5C';

/**
 * Home-tab promo claim overlay for buyer platform deals.
 *
 * @param {{
 *   visible: boolean;
 *   offer: null | {
 *     name?: string;
 *     enabled?: boolean;
 *     type?: string;
 *     discountAmount?: number;
 *     discountPercentage?: number;
 *     minimumOrderAmount?: number;
 *     freeShippingEnabled?: boolean;
 *     freeShippingMinimumOrderAmount?: number;
 *     freeShippingMaximumSubsidy?: number;
 *   };
 *   onClaim: () => void;
 *   onDismiss: () => void;
 * }} props
 */
export default function PromoClaimModal({ visible, offer, onClaim, onDismiss }) {
  const copy = useMemo(() => buildPromoCopy(offer), [offer]);
  if (!offer?.enabled || !copy) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onDismiss} accessibilityLabel="Dismiss promotion" />
        <View style={styles.stage} pointerEvents="box-none">
          <Pressable onPress={onDismiss} hitSlop={8} accessibilityRole="button">
            <Text style={styles.leave}>Leave the promotion ›</Text>
          </Pressable>

          <View style={styles.giftWrap}>
            <View style={styles.sparkOuter} />
            <View style={styles.sparkInner} />
            <View style={styles.heartTL}>
              <Icon name="heart-outline" size={28} color="rgba(0,146,110,0.55)" />
            </View>
            <View style={styles.heartBR}>
              <Icon name="heart-outline" size={34} color="rgba(0,146,110,0.4)" />
            </View>
            <View style={styles.giftBox}>
              <View style={styles.giftLid} />
              <View style={styles.giftBody}>
                <View style={styles.giftRibbonV} />
                <View style={styles.giftRibbonH} />
                <Text style={styles.freeText}>FREE</Text>
              </View>
              <View style={styles.giftBow}>
                <Icon name="gift" size={34} color="#FFFFFF" />
              </View>
            </View>
          </View>

          <Text style={styles.headline}>{copy.headline}</Text>
          {copy.lines.map((line) => (
            <Text key={line} style={styles.line}>
              {line}
            </Text>
          ))}

          <Pressable
            style={({ pressed }) => [styles.claimBtn, pressed && styles.claimBtnPressed]}
            onPress={onClaim}
            accessibilityRole="button"
            accessibilityLabel="Claim Now"
          >
            <Text style={styles.claimText}>Claim Now</Text>
          </Pressable>

          <View style={styles.disclaimer}>
            <Text style={styles.disclaimerText}>{copy.disclaimer}</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * @param {null | Record<string, unknown>} offer
 */
function buildPromoCopy(offer) {
  if (!offer?.enabled) return null;
  const discountAmount = Math.max(0, Number(offer.discountAmount) || 0);
  const discountPct = Math.max(0, Number(offer.discountPercentage) || 0);
  const promoMin = Math.max(0, Number(offer.minimumOrderAmount) || 0);
  const freeEnabled = Boolean(offer.freeShippingEnabled);
  const freeMin = Math.max(0, Number(offer.freeShippingMinimumOrderAmount) || 0);
  const freeCap = Math.max(0, Number(offer.freeShippingMaximumSubsidy) || 0);
  const type = String(offer.type || '').toUpperCase();

  const lines = [];
  if (type === 'PERCENTAGE' && discountPct > 0) {
    lines.push(`Get ${discountPct}% off your items`);
  } else if (discountAmount > 0) {
    lines.push(`Get ${formatNaira(discountAmount)} off your items`);
  }
  if (freeEnabled) {
    lines.push(
      freeCap > 0
        ? `Free shipping up to ${formatNaira(freeCap)}`
        : 'Free shipping on eligible orders',
    );
  }
  if (!lines.length) return null;

  const mins = [promoMin, freeEnabled ? freeMin : 0].filter((n) => n > 0);
  const threshold = mins.length ? Math.min(...mins) : 0;
  const disclaimer =
    threshold > 0
      ? `Applies to orders from ${formatNaira(threshold)}. Escrow fees still apply.`
      : 'Limited-time DeeDyte platform offer. Escrow fees still apply.';

  return {
    headline: freeEnabled && (discountAmount > 0 || discountPct > 0)
      ? 'Discount + free shipping'
      : freeEnabled
        ? 'Free shipping for you'
        : 'A discount for you',
    lines,
    disclaimer,
  };
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 24,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  stage: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  leave: {
    alignSelf: 'flex-end',
    marginBottom: 18,
    color: 'rgba(255,255,255,0.88)',
    fontSize: 14,
    fontWeight: '600',
  },
  giftWrap: {
    width: 220,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  sparkOuter: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: 'rgba(0,146,110,0.18)',
  },
  sparkInner: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(0,146,110,0.28)',
  },
  heartTL: {
    position: 'absolute',
    top: 18,
    left: 18,
  },
  heartBR: {
    position: 'absolute',
    right: 12,
    bottom: 28,
  },
  giftBox: {
    width: 132,
    height: 132,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  giftLid: {
    width: 140,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#00B887',
    marginBottom: -6,
    zIndex: 2,
  },
  giftBody: {
    width: 120,
    height: 96,
    borderRadius: 12,
    backgroundColor: BRAND,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  giftRibbonV: {
    position: 'absolute',
    width: 18,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  giftRibbonH: {
    position: 'absolute',
    height: 18,
    left: 0,
    right: 0,
    top: 36,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  giftBow: {
    position: 'absolute',
    top: -8,
    zIndex: 3,
  },
  freeText: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '900',
    fontStyle: 'italic',
    letterSpacing: 1,
    textShadowColor: 'rgba(0,0,0,0.25)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 4,
  },
  headline: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  line: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 4,
  },
  claimBtn: {
    marginTop: 18,
    minWidth: 220,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 28,
    backgroundColor: BRAND,
    alignItems: 'center',
    shadowColor: BRAND_DARK,
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  claimBtnPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.98 }],
  },
  claimText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  disclaimer: {
    marginTop: 14,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  disclaimerText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
});
