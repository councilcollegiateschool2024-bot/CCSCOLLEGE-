interface CapacitorConfigShape {
  appId: string;
  appName: string;
  webDir: string;
  server?: {
    url?: string;
    androidScheme?: 'http' | 'https';
    cleartext?: boolean;
    allowNavigation?: string[];
  };
  android?: {
    allowMixedContent?: boolean;
    webContentsDebuggingEnabled?: boolean;
  };
  plugins?: Record<string, Record<string, unknown>>;
}

export const ONLINE_APP_URL =
  'https://councilcollegiateschool2024-bot.github.io/ccs-college-2024/';

const config: CapacitorConfigShape = {
  appId: 'com.ccscollege.app',
  appName: 'Council Collegiate School',
  webDir: 'dist',
  server: {
    url: ONLINE_APP_URL,
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: [
      'councilcollegiateschool2024-bot.github.io',
      '*.github.io',
      'script.google.com',
      'script.googleusercontent.com',
    ],
  },
  android: {
    allowMixedContent: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
