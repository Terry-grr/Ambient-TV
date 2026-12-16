import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ambient.tvlauncher',
  appName: 'Ambient TV Launcher',
  webDir: 'dist',
  loggingBehavior: 'production',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#050608',
    loggingBehavior: 'production',
    webContentsDebuggingEnabled: false,
  },
};

export default config;
