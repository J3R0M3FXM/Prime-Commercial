import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ph.primenetwork.prime',
  appName: 'PRIME Services',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_prime' },
    App: {
      urlScheme: 'prime',
    },
  },
};

export default config;
