import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useRef } from "react";
import { AppState, Dimensions, Image, Platform, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../hooks/useAuth";
import { invoiceFromLink, loadPendingDeferredLink } from "../auth/deferredLink";
import { signedOutAuthIntent } from "../auth/session";

const w = Dimensions.get("screen").width;
const h = Dimensions.get("screen").height;

/** Max time the splash waits for Google Play to return the install referrer. */
const REFERRER_WAIT_MS = 3000;
/** iOS paste permission can take longer than the Android referrer wait. */
const IOS_CLIPBOARD_WAIT_MS = 20000;

export function SplashScreen() {
    const navigation = useNavigation();
    const { setPreAuthChoice } = useAuth();
    const continued = useRef(false);
    const timerDone = useRef(false);
    /** @type {React.MutableRefObject<null | 'customer' | 'vendor' | 'default'>} */
    const destination = useRef(null);

    const replaceToDestination = useCallback(() => {
        void (async () => {
            if (destination.current === 'customer') {
                const intent = await signedOutAuthIntent();
                navigation.replace('AuthMethod', { allowSkip: true, intentRole: 'customer', intent });
                return;
            }
            if (destination.current === 'vendor') {
                const intent = await signedOutAuthIntent();
                navigation.replace('AuthMethod', { allowSkip: false, intentRole: 'vendor', intent });
                return;
            }
            navigation.replace("AuthPurpose");
        })();
    }, [navigation]);

    const goNext = useCallback(() => {
        if (continued.current) return;
        if (!timerDone.current || destination.current == null) return;
        if (AppState.currentState !== 'active') return;
        continued.current = true;
        replaceToDestination();
    }, [replaceToDestination]);

    useEffect(() => {
        let cancelled = false;
        const timeout = new Promise((resolve) => {
            setTimeout(() => resolve(null), Platform.OS === 'ios' ? IOS_CLIPBOARD_WAIT_MS : REFERRER_WAIT_MS);
        });
        const pending = loadPendingDeferredLink();
        Promise.race([pending, timeout])
            .then(async (link) => {
                if (cancelled) return;
                if (link) {
                    if (invoiceFromLink(link)) {
                        await setPreAuthChoice('vendor').catch(() => {});
                        destination.current = 'vendor';
                    } else {
                        await setPreAuthChoice('customer').catch(() => {});
                        destination.current = 'customer';
                    }
                } else {
                    destination.current = 'default';
                }
            })
            .catch(() => {
                destination.current = 'default';
            })
            .finally(() => {
                if (!cancelled) goNext();
            });
        pending.then(async (link) => {
            if (cancelled || !link || destination.current === 'customer' || destination.current === 'vendor') return;
            if (invoiceFromLink(link)) {
                await setPreAuthChoice('vendor').catch(() => {});
                destination.current = 'vendor';
            } else {
                await setPreAuthChoice('customer').catch(() => {});
                destination.current = 'customer';
            }
            if (continued.current) replaceToDestination();
        }).catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [goNext, setPreAuthChoice]);

    useEffect(() => {
        const timer = setTimeout(() => {
            timerDone.current = true;
            goNext();
        }, 2000);
        const sub = AppState.addEventListener('change', (next) => {
            if (next === 'active') goNext();
        });
        return () => {
            clearTimeout(timer);
            sub.remove();
        };
    }, [goNext]);

    useFocusEffect(useCallback(() => {
        if (!continued.current) return undefined;
        replaceToDestination();
        return undefined;
    }, [replaceToDestination]));

    return (
        <View style={styles.root}>
            <View style={styles.brand}>
                <Image
                    style={styles.logo}
                    source={require("../assets/Deedyte.png")}
                />
                <Text style={styles.title}>Deedyte</Text>
            </View>
            <Text>Sponsored By THETABEAM</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        height: h,
        width: w,
        backgroundColor: "#fff",
        display: "flex",
        alignItems: "center",
        flexDirection: "column",
        justifyContent: "space-evenly",
    },
    brand: {
        display: "flex",
        alignItems: "center",
        flexDirection: "column",
        justifyContent: "center",
    },
    logo: {
        height: 60,
        width: 60,
        marginBottom: 20,
    },
    title: {
        fontSize: 25,
    },
});
