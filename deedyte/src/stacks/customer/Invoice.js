import { createNativeStackNavigator } from '@react-navigation/native-stack';
import InvoiceHubScreen from '../../pages/customer/InvoiceHub';
import InvoiceListScreen from '../../pages/customer/InvoiceList';
import InvoiceDetailScreen from '../../pages/customer/InvoiceDetail';
import RequestInvoiceScreen from '../../pages/customer/RequestInvoice';
import CartCheckoutScreen from '../../pages/customer/CartCheckoutScreen';

const CustomerInvoiceStack = createNativeStackNavigator();

const cartCheckoutOpt = {
  title: 'Checkout',
  headerBackTitle: 'Back',
};

/**
 * Invoice tab: hub + nested invoice list and request invoice (customer).
 */
export function CustomerInvoiceStackScreen() {
  return (
    <CustomerInvoiceStack.Navigator screenOptions={{ headerShown: true }}>
      <CustomerInvoiceStack.Screen
        name="InvoiceHub"
        component={InvoiceHubScreen}
        options={{
          title: 'Invoice',
          headerBackVisible: false,
        }}
      />
      <CustomerInvoiceStack.Screen
        name="InvoiceList"
        component={InvoiceListScreen}
        options={{
          title: 'Invoices',
          headerBackTitle: 'Invoice',
        }}
      />
      <CustomerInvoiceStack.Screen
        name="InvoiceDetail"
        component={InvoiceDetailScreen}
        options={{
          title: 'Invoice',
          headerBackTitle: 'Invoices',
        }}
      />
      <CustomerInvoiceStack.Screen
        name="RequestInvoice"
        component={RequestInvoiceScreen}
        options={{
          title: 'Request invoice',
          headerBackTitle: 'Invoice',
        }}
      />
      <CustomerInvoiceStack.Screen
        name="Cart-checkout"
        component={CartCheckoutScreen}
        options={cartCheckoutOpt}
      />
    </CustomerInvoiceStack.Navigator>
  );
}
