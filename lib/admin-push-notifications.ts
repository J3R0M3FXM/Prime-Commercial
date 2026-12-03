import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { startNativeAdminAlerts } from './secure-admin-auth';

let initialized = false;

export async function initializeAdminPushNotifications(): Promise<void> {
  if (initialized || !Capacitor.isNativePlatform()) return;
  const permission = await LocalNotifications.checkPermissions();
  const granted = permission.display === 'granted' ? permission : await LocalNotifications.requestPermissions();
  if (granted.display !== 'granted') return;
  await startNativeAdminAlerts();
  initialized = true;
}
