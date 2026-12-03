import type { CapacitorConfig } from '@capacitor/cli';

// Default is the light Sky theme (#ECF3FF). The native window/bars follow the live theme via the BoloTheme plugin.
const config: CapacitorConfig = {
  appId: 'ltd.bsoft.bolo',
  appName: 'Bolo',
  webDir: 'dist',
  backgroundColor: '#ECF3FF',
  server: { androidScheme: 'https' },
  android: { backgroundColor: '#ECF3FF', allowMixedContent: false },
};

export default config;
