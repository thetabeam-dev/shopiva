

import React, { useCallback, useEffect, useRef } from 'react';
import RootNavigator from './authentication';
import {
  Alert,
  AppState,
  Linking,
  SafeAreaView,
  StatusBar,
  StyleSheet,
} from 'react-native';

import axios from 'axios'
import { NavigationContainer } from '@react-navigation/native';
import { parseOAuthCallbackUrl, oauthErrorMessage } from '../api/oauth';
import AuthBootstrap from '../auth/AuthBootstrap';
import CategoryBootstrap from '../categories/CategoryBootstrap';
import PushPermissionBootstrap from '../components/PushPermissionBootstrap';
import { useAuth } from '../hooks/useAuth';
import { Provider, useDispatch } from 'react-redux';
import store from "../../redux/store"
import Tools from "../utils/gen"
import { set_nested_nav } from '../../redux/nested_nav';
import { navigationRef } from './root';
import { connectChatSocket } from '../socket/chatSocket';
import { DEFAULT_API_BASE_URL } from '../api/config';
import { getMessaging } from '@react-native-firebase/messaging';
import { getStoredUser, signedOutAuthIntent } from '../auth/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  checkoutFromLink,
  discardPendingDeferredLink,
  exchangeCheckoutMagicLink,
  exchangeOrderMagicLink,
  invoiceFromLink,
  loadPendingDeferredLink,
  numericOrderFromLink,
  openPendingDeferredCheckout,
  openPendingDeferredInvoice,
  openPendingDeferredOrder,
  openPendingDeferredProduct,
  openPendingDeferredReferral,
  orderFromLink,
  queueProductLink,
  referralFromLink,
} from '../auth/deferredLink';


export { navigationRef, navigate } from './root';

/** Renders inside `<Provider>` so `useDispatch` and navigation share one Redux context. */
function NavigationTree() {
  const dispatch = useDispatch();
  const { signIn, status, activeRole, initialAppRoute, isGuest, setActiveRole, setPreAuthChoice } = useAuth();

  const authRef = useRef({ status, activeRole, initialAppRoute, isGuest });
  authRef.current = { status, activeRole, initialAppRoute, isGuest };
  const switchingRole = useRef(false);

  const handlePendingInvoice = useCallback(async () => {
    const auth = authRef.current;
    const pending = await loadPendingDeferredLink();
    const target = invoiceFromLink(pending);
    if (!target) return;

    if (auth.status === 'signedOut') {
      const route = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : 'Splash';
      if (route === 'Splash' || route === 'AuthMethod' || route === 'Login' || route === 'SignUp') return;
      await setPreAuthChoice('vendor').catch(() => {});
      const intent = await signedOutAuthIntent();
      navigationRef.navigate('AuthMethod', { allowSkip: false, intentRole: 'vendor', intent });
      return;
    }
    if (auth.status !== 'signedIn') return;

    if (auth.activeRole !== 'vendor') {
      if (switchingRole.current) return;
      switchingRole.current = true;
      try {
        await setActiveRole('vendor');
      } catch {
        void discardPendingDeferredLink();
      } finally {
        switchingRole.current = false;
      }
      return;
    }

    void openPendingDeferredInvoice();
  }, [setActiveRole, setPreAuthChoice]);

  const handlePendingOrder = useCallback(async () => {
    const auth = authRef.current;
    const pending = await loadPendingDeferredLink();
    const numeric = numericOrderFromLink(pending);
    if (numeric) {
      if (auth.status === 'signedOut' || auth.isGuest) {
        const route = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : 'Splash';
        if (route === 'Splash' || route === 'AuthMethod' || route === 'Login' || route === 'SignUp') return;
        await setPreAuthChoice('customer').catch(() => {});
        const intent = await signedOutAuthIntent();
        navigationRef.navigate('AuthMethod', { allowSkip: true, intentRole: 'customer', intent });
        return;
      }
      if (auth.status !== 'signedIn') return;
      if (auth.activeRole === 'vendor') {
        if (switchingRole.current) return;
        switchingRole.current = true;
        try {
          await setActiveRole('customer');
        } catch {
          void discardPendingDeferredLink();
        } finally {
          switchingRole.current = false;
        }
        return;
      }
      if (auth.isGuest || auth.initialAppRoute === 'home') void openPendingDeferredOrder();
      return;
    }
    const target = orderFromLink(pending);
    if (!target) return;

    if (auth.status === 'signedOut' || auth.isGuest) {
      if (checkoutAuthInFlight.current) return;
      checkoutAuthInFlight.current = true;
      try {
        const session = await exchangeOrderMagicLink(target.orderToken, target.vendor);
        if (session?.token) await signIn(session.token, session.user);
      } catch (error) {
        Alert.alert('Order', error instanceof Error ? error.message : 'Could not open this order.');
      } finally {
        checkoutAuthInFlight.current = false;
      }
      return;
    }
    if (auth.status !== 'signedIn') return;
    if (target.vendor && auth.activeRole !== 'vendor') {
      if (switchingRole.current) return;
      switchingRole.current = true;
      try {
        await setActiveRole('vendor');
      } catch {
        void discardPendingDeferredLink();
      } finally {
        switchingRole.current = false;
      }
      return;
    }
    if (!target.vendor && auth.activeRole === 'vendor') {
      if (switchingRole.current) return;
      switchingRole.current = true;
      try {
        await setActiveRole('customer');
      } catch {
        void discardPendingDeferredLink();
      } finally {
        switchingRole.current = false;
      }
      return;
    }
    if (auth.isGuest || auth.initialAppRoute === 'home') void openPendingDeferredOrder();
  }, [setActiveRole, setPreAuthChoice, signIn]);

  const checkoutAuthInFlight = useRef(false);

  const handlePendingCheckout = useCallback(async () => {
    const auth = authRef.current;
    const pending = await loadPendingDeferredLink();
    const target = checkoutFromLink(pending);
    if (!target) return;

    const needsSignIn = auth.status === 'signedOut' || auth.isGuest;
    if (needsSignIn) {
      if (target.magicToken) {
        if (checkoutAuthInFlight.current) return;
        checkoutAuthInFlight.current = true;
        try {
          const session = await exchangeCheckoutMagicLink(target.magicToken);
          if (session?.token) await signIn(session.token, session.user);
        } catch (error) {
          Alert.alert('Checkout', error instanceof Error ? error.message : 'Could not sign you in for checkout.');
        } finally {
          checkoutAuthInFlight.current = false;
        }
        return;
      }
      const route = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : 'Splash';
      if (route === 'Splash' || route === 'AuthMethod' || route === 'Login' || route === 'SignUp') return;
      await setPreAuthChoice('customer').catch(() => {});
      const intent = await signedOutAuthIntent();
      navigationRef.navigate('AuthMethod', { allowSkip: true, intentRole: 'customer', intent });
      return;
    }
    if (auth.status !== 'signedIn') return;
    if (target.magicToken && !target.productId) {
      if (checkoutAuthInFlight.current) return;
      checkoutAuthInFlight.current = true;
      try {
        const session = await exchangeCheckoutMagicLink(target.magicToken);
        if (session?.token) await signIn(session.token, session.user);
      } catch (error) {
        Alert.alert('Checkout', error instanceof Error ? error.message : 'Could not open checkout.');
      } finally {
        checkoutAuthInFlight.current = false;
      }
      return;
    }
    if (auth.activeRole === 'vendor') {
      if (switchingRole.current) return;
      switchingRole.current = true;
      try {
        await setActiveRole('customer');
      } catch {
        void discardPendingDeferredLink();
      } finally {
        switchingRole.current = false;
      }
      return;
    }
    if (auth.initialAppRoute === 'home') void openPendingDeferredCheckout();
  }, [setActiveRole, setPreAuthChoice, signIn]);

  const handlePendingProduct = useCallback(async () => {
    const auth = authRef.current;
    const pending = await loadPendingDeferredLink();
    if (invoiceFromLink(pending)) {
      void handlePendingInvoice();
      return;
    }
    if (orderFromLink(pending) || numericOrderFromLink(pending)) {
      void handlePendingOrder();
      return;
    }
    if (referralFromLink(pending)) {
      if (auth.status === 'signedOut') {
        const route = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : 'Splash';
        if (route === 'Splash' || route === 'AuthMethod' || route === 'Login' || route === 'SignUp') return;
        await setPreAuthChoice('customer').catch(() => {});
        const intent = await signedOutAuthIntent();
        navigationRef.navigate('AuthMethod', { allowSkip: true, intentRole: 'customer', intent });
        return;
      }
      if (auth.status === 'signedIn' || auth.isGuest) void openPendingDeferredReferral();
      return;
    }
    if (checkoutFromLink(pending)) {
      void handlePendingCheckout();
      return;
    }
    if (auth.status === 'signedOut') {
      // Splash, Login, and SignUp already take a pending link to customer auth.
      const route = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : 'Splash';
      if (route === 'Splash' || route === 'AuthMethod' || route === 'Login' || route === 'SignUp') return;
      if (!pending) return;
      await setPreAuthChoice('customer').catch(() => {});
      const intent = await signedOutAuthIntent();
      navigationRef.navigate('AuthMethod', { allowSkip: true, intentRole: 'customer', intent });
      return;
    }
    if (auth.status !== 'signedIn') return;
    if (auth.activeRole === 'vendor') {
      if (switchingRole.current || !pending) return;
      switchingRole.current = true;
      // The role change re-runs the effect below, which opens the product
      // once the customer tabs are mounted.
      try {
        await setActiveRole('customer');
      } catch {
        void discardPendingDeferredLink();
      } finally {
        switchingRole.current = false;
      }
      return;
    }
    if (auth.isGuest || auth.initialAppRoute === 'home') void openPendingDeferredProduct();
  }, [setActiveRole, setPreAuthChoice, handlePendingInvoice, handlePendingOrder, handlePendingCheckout]);

  useEffect(() => {
    void handlePendingProduct();
  }, [status, activeRole, initialAppRoute, isGuest, handlePendingProduct]);

  const handleProductUrl = useCallback(async (url) => {
    if (await queueProductLink(url)) void handlePendingProduct();
  }, [handlePendingProduct]);

  const handleOAuthUrl = useCallback(
    async (url) => {
      if (!url || !String(url).includes('deedyte://oauth')) {
        return;
      }
      const parsed = parseOAuthCallbackUrl(String(url));
      if (!parsed) {
        return;
      }
      if (parsed.error) {
        Alert.alert('Sign-in', oauthErrorMessage(parsed.error));
        return;
      }
      if (!parsed.token) {
        return;
      }
      try {
        await signIn(parsed.token, parsed.user ?? null);
      } catch (e) {
        Alert.alert('Sign-in', e instanceof Error ? e.message : String(e));
      }
    },
    [signIn],
  );

  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      void handleOAuthUrl(url);
      void handleProductUrl(url);
    });
    Linking.getInitialURL().then((url) => {
      if (url) {
        void handleOAuthUrl(url);
        void handleProductUrl(url);
      }
    });
    return () => sub.remove();
  }, [handleOAuthUrl, handleProductUrl]);

  useEffect(() => {
    if (status !== 'signedIn') return undefined;
    connectChatSocket().catch(() => { });
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') connectChatSocket().catch(() => { });
    });
    return () => sub.remove();
  }, [status]);

  useEffect(() => {
    async function getFcm() {
      const u = await getStoredUser();
      if (!u) return;
      if (u.devicetoken) return;
      const fcm = await AsyncStorage.getItem("fcm");
      if (!fcm) return;
      axios.post(`${DEFAULT_API_BASE_URL}/update-fcm`, {
        u_id: u?.id,
        fcm: fcm
      })
        .then((res) => {
          //  console.log(res.data)
        })
        .catch(err => {
          //  console.log(err)
        })
    }
    getFcm()
  }, []);

  useEffect(() => {
    try {
      const unsub = getMessaging().onTokenRefresh(async (token) => {
        const u = await getStoredUser();
        if (!token || !u?.id) return;
        axios.post(`${DEFAULT_API_BASE_URL}/update-fcm`, {
          u_id: u.id,
          fcm: token,
        }).catch(() => { });
      });
      return () => {
        if (typeof unsub === 'function') unsub();
      };
    } catch (error) {
      console.warn(
        '[fcm] onTokenRefresh failed:',
        error instanceof Error ? error.message : String(error),
      );
      return undefined;
    }
  }, []);

  return (
    <NavigationContainer
      ref={navigationRef}
      onStateChange={async () => {
        const currentRoute = navigationRef.current?.getCurrentRoute();
        const name = currentRoute?.name;
        console.log(name);

        if (name) {
          console.log('📍 Current screen:', name);
          const rootTabRoutes = new Set([
            "Home",
            "Activities",
            "Chat",
            "chat-list",
            "Cart",
            "Catalog",
            "Profile",
            "Explore",
            "Wallet",
            "Products",
            "Invoice",
            "InvoiceHub",
            // 'home',
            // 'profile-main',
            // 'chat-list',
            // 'vendor-chat-list',
            // 'order-list',
            // 'dispute-list',
            // 'Home',
            // 'Cart',
            // 'Orders',
            // 'Chat',
            // 'Dispute',
            // 'Profile',
            // 'Activities',
            // 'Products',
            // 'Inventory',
            // 'VendorProductsHub',
            // 'VendorProductList',
            // 'VendorInventory',
            // 'VendorCreateProduct',
            // 'VendorOrdersHub',
            // 'VendorOrderFlow',
            // 'VendorDisputeFlow',
            // 'VendorDashboard',
            // 'CustomerOrdersHub',
            // 'CustomerOrderFlow',
            // 'CustomerDisputeFlow',
          ]);

          if (rootTabRoutes.has(name)) {
            dispatch(set_nested_nav({ boolean: true, id: Tools.generateId() }));
          } else {
            dispatch(set_nested_nav({ boolean: false, id: Tools.generateId() }));
          }
        }
      }}
    >
      <RootNavigator />
    </NavigationContainer>
  );
}

function NavigationHandler() {
  return (
    <>
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" translucent={false} />
        <Provider store={store}>
          <AuthBootstrap />
          <CategoryBootstrap />
          <PushPermissionBootstrap />
          <NavigationTree />
        </Provider>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
});

export default NavigationHandler;
