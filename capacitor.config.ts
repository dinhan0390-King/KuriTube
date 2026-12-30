import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kuritube.app',
  appName: 'KuriTube',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    hostname: 'com.kuritube.app',
  },
  android: {
    backgroundColor: '#ede8df',
  },
};

export default config;
