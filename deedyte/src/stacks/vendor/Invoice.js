import { createNativeStackNavigator } from '@react-navigation/native-stack';
import InvoiceHubScreen from '../../pages/vendor/InvoiceHub';
import InvoiceListScreen from '../../pages/vendor/InvoiceList';
import InvoiceRequestsScreen from '../../pages/vendor/InvoiceRequests';
import CreateInvoiceScreen from '../../pages/vendor/CreateInvoice';

const VendorInvoiceStack = createNativeStackNavigator();

/**
 * Invoice tab: hub + requests + list; create only from a customer request.
 */
export function VendorInvoiceStackScreen() {
  return (
    <VendorInvoiceStack.Navigator screenOptions={{ headerShown: true }}>
      <VendorInvoiceStack.Screen
        name="InvoiceHub"
        component={InvoiceHubScreen}
        options={{
          title: 'Invoice',
          headerBackVisible: false,
        }}
      />
      <VendorInvoiceStack.Screen
        name="InvoiceRequests"
        component={InvoiceRequestsScreen}
        options={{
          title: 'Invoice requests',
          headerBackTitle: 'Invoice',
        }}
      />
      <VendorInvoiceStack.Screen
        name="InvoiceList"
        component={InvoiceListScreen}
        options={{
          title: 'Invoices',
          headerBackTitle: 'Invoice',
        }}
      />
      <VendorInvoiceStack.Screen
        name="CreateInvoice"
        component={CreateInvoiceScreen}
        options={{
          title: 'Create invoice',
          headerBackTitle: 'Requests',
        }}
      />
    </VendorInvoiceStack.Navigator>
  );
}
