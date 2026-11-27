import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ltd.bsoft.bolo',
  appName: 'Bolo',
  webDir: 'dist',
  backgroundColor: '#0b0b10',
  server: { androidScheme: 'https' },
  android: { backgroundColor: '#0b0b10', allowMixedContent: false },
};

export default config;
