import type { ReactNode } from 'react';
import './globals.css';

export const metadata = {
  title: 'Video & Audio Editor',
  description: 'Edit video and audio on your device. Nothing is uploaded.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#17181b',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
