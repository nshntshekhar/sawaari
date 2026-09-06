import React from 'react';
import { NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Text } from 'react-native';

import { colors, fontSize, weight } from '../theme';
import { useSession } from '../hooks';
import { SignInScreen } from '../screens/auth/SignInScreen';
import { HomeScreen } from '../screens/rider/HomeScreen';
import { SearchingScreen } from '../screens/rider/SearchingScreen';
import { DriverAssignedScreen } from '../screens/rider/DriverAssignedScreen';
import { OnTripScreen } from '../screens/rider/OnTripScreen';
import { RatingScreen } from '../screens/rider/RatingScreen';
import { DashboardScreen } from '../screens/driver/DashboardScreen';
import { RideRequestScreen } from '../screens/driver/RideRequestScreen';
import { ActiveTripScreen } from '../screens/driver/ActiveTripScreen';
import { EarningsScreen } from '../screens/driver/EarningsScreen';
import type {
  AuthStackParamList,
  DriverStackParamList,
  DriverTabParamList,
  RiderStackParamList,
} from './types';

const navTheme: Theme = {
  dark: false,
  colors: {
    primary: colors.brand600,
    background: colors.canvas,
    card: colors.surface,
    text: colors.ink900,
    border: colors.ink100,
    notification: colors.danger,
  },
};

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const RiderStack = createNativeStackNavigator<RiderStackParamList>();
const DriverStack = createNativeStackNavigator<DriverStackParamList>();
const DriverTabs = createBottomTabNavigator<DriverTabParamList>();

const TabIcon = ({ glyph, focused }: { glyph: string; focused: boolean }): React.JSX.Element => (
  <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.45 }}>{glyph}</Text>
);

function DriverTabsNavigator(): React.JSX.Element {
  return (
    <DriverTabs.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand600,
        tabBarInactiveTintColor: colors.ink400,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.ink100 },
        tabBarLabelStyle: { fontSize: fontSize.xs, fontWeight: weight.semibold },
      }}
    >
      <DriverTabs.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon glyph="🛺" focused={focused} /> }}
      />
      <DriverTabs.Screen
        name="Earnings"
        component={EarningsScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon glyph="₹" focused={focused} /> }}
      />
    </DriverTabs.Navigator>
  );
}

/**
 * One navigator, three shapes: signed out, rider, driver.
 *
 * Which one renders follows the session's role, so the same build is both apps
 * — a driver signing in on their phone gets the driver screens without a
 * separate binary.
 */
export function RootNavigator(): React.JSX.Element {
  const session = useSession();

  return (
    <NavigationContainer theme={navTheme}>
      {session === null ? (
        <AuthStack.Navigator screenOptions={{ headerShown: false }}>
          <AuthStack.Screen name="SignIn" component={SignInScreen} />
        </AuthStack.Navigator>
      ) : session.role === 'driver' ? (
        <DriverStack.Navigator screenOptions={{ headerShown: false }}>
          <DriverStack.Screen name="DriverTabs" component={DriverTabsNavigator} />
          <DriverStack.Screen
            name="RideRequest"
            component={RideRequestScreen}
            options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
          />
          <DriverStack.Screen name="ActiveTrip" component={ActiveTripScreen} />
        </DriverStack.Navigator>
      ) : (
        <RiderStack.Navigator screenOptions={{ headerShown: false }}>
          <RiderStack.Screen name="Home" component={HomeScreen} />
          <RiderStack.Screen name="Searching" component={SearchingScreen} />
          <RiderStack.Screen name="DriverAssigned" component={DriverAssignedScreen} />
          <RiderStack.Screen name="OnTrip" component={OnTripScreen} />
          <RiderStack.Screen name="Rating" component={RatingScreen} />
        </RiderStack.Navigator>
      )}
    </NavigationContainer>
  );
}
