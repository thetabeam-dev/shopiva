import * as React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useSelector, useDispatch } from 'react-redux';
import { HomeStackScreen } from '../stacks/customer/Home';
import { ExploreStackScreen } from '../stacks/customer/Explore';
import { ProfileStackScreen } from '../stacks/customer/Profile';
import { CartStackScreen } from '../stacks/customer/Cart';
import { WalletStackScreen } from '../stacks/Wallet';
import { ActivitiesStackScreen } from '../stacks/customer/Activities';
import { ChatStackScreen } from '../stacks/customer/Chat';
import { CustomerInvoiceStackScreen } from '../stacks/customer/Invoice';
import { ProfileProvider } from '../context/ProfileContext';
import { useAuth } from '../hooks/useAuth';
import { useUnreadChatTotal } from '../components/UnreadMessageBadge';
import { listNotifications } from '../api/user';
import { refreshPendingReviewCount, usePendingReviewCount } from '../hooks/usePendingReviewCount';
import { set_notifications } from '../../redux/notifications';
import { hydrateCommerceKind } from '../../redux/commerceKindSlice';
import { INVOICES_ENABLED } from '../features/featureFlags';

const Tab = createBottomTabNavigator();

function useActivitiesBadge() {
  const dispatch = useDispatch();
  const { activeRole } = useAuth();
  const chatTotal = useUnreadChatTotal();
  const reviewCount = usePendingReviewCount();
  const items = useSelector((state) => state.notifications?.items ?? []);

  React.useEffect(() => {
    listNotifications(activeRole)
      .then((rows) => dispatch(set_notifications(rows)))
      .catch(() => {});
  }, [activeRole, dispatch]);

  const role = activeRole === 'vendor' ? 'vendor' : 'buyer';
  const changes = items.filter((item) => {
    if (String(item?.status ?? '').toLowerCase() === 'read') return false;
    const source = String(item?.source_type ?? '').toLowerCase();
    if (!['order', 'return', 'dispute'].includes(source)) return false;
    const itemRole = String(item?.role ?? '').toLowerCase();
    if (role === 'vendor') return itemRole === 'vendor' || itemRole === 'seller';
    return itemRole === 'buyer' || itemRole === 'customer';
  }).length;

  const total = changes + reviewCount;
  return total > 0 ? total : undefined;
}

export default function CustomerTab() {
  const dispatch = useDispatch();
  const { nested_nav } = useSelector(s => s?.nested_nav);
  const { isGuest } = useAuth();
  const activitiesBadge = useActivitiesBadge();
  const chatTotal = useUnreadChatTotal();
  const chatBadge = chatTotal > 0 ? chatTotal : undefined;
  const [tabBarStyle, setTabBarStyle] = React.useState('flex');

  React.useEffect(() => {
    void dispatch(hydrateCommerceKind());
  }, [dispatch]);

  React.useEffect(() => {
    if (nested_nav?.boolean) {
      setTabBarStyle('flex');
    } else {
      setTabBarStyle('none');
    }
  }, [nested_nav]);

  return (
    <ProfileProvider>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          tabBarIcon: ({ focused, size, color }) => {
            let iconName = 'ellipse-outline';

            if (route.name === 'Home') {
              iconName = focused ? 'home' : 'home-outline';
            } else if (route.name === 'Explore') {
              iconName = focused ? 'compass' : 'compass-outline';
            } else if (route.name === 'Activities') {
              iconName = focused ? 'pulse' : 'pulse-outline';
            } else if (route.name === 'Chat') {
              iconName = focused ? 'chatbubbles' : 'chatbubbles-outline';
            } else if (route.name === 'Invoice') {
              iconName = focused ? 'document-text' : 'document-text-outline';
            } else if (route.name === 'Cart') {
              iconName = focused ? 'cart' : 'cart-outline';
            } else if (route.name === 'Wallet') {
              iconName = focused ? 'wallet' : 'wallet-outline';
            } else if (route.name === 'Profile') {
              iconName = focused ? 'person-circle' : 'person-circle-outline';
            }
            return <Ionicons name={iconName} size={size} color={color} />;
          },
          tabBarActiveTintColor: '#00926E',
          tabBarInactiveTintColor: '#000000',
          headerShown: false,
          tabBarStyle: {
            display: tabBarStyle,
          },
        })}
      >
        <Tab.Screen name="Home" component={HomeStackScreen} />
        <Tab.Screen name="Explore" component={ExploreStackScreen} />
        {isGuest ? null : <Tab.Screen name="Cart" component={CartStackScreen} />}
        {isGuest || !INVOICES_ENABLED ? null : (
          <Tab.Screen name="Invoice" component={CustomerInvoiceStackScreen} />
        )}
        {isGuest ? null : (
          <Tab.Screen
            name="Activities"
            component={ActivitiesStackScreen}
            options={{ tabBarBadge: activitiesBadge }}
          />
        )}
        {isGuest ? null : (
          <Tab.Screen
            name="Chat"
            component={ChatStackScreen}
            options={{ tabBarBadge: chatBadge }}
          />
        )}
        {isGuest ? null : <Tab.Screen name="Wallet" component={WalletStackScreen} />}
        <Tab.Screen name="Profile" component={ProfileStackScreen} />
      </Tab.Navigator>
    </ProfileProvider>
  );
}
