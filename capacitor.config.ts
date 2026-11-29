import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.stridelens.app',
  appName: 'StrideLens',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
