import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.videoeditor',
  appName: 'Video Editor',
  // The static export of apps/web (built without a base path)
  webDir: '../web/out',
  backgroundColor: '#17181b',
};

export default config;
