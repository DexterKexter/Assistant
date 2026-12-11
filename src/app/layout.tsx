import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";
import "./fonts/fonts.css";
import "./globals.css";
import { PWARegister } from "@/components/pwa-register";
import inter from "./fonts/inter-latin.woff2";
import interCyrillic from "./fonts/inter-cyrillic.woff2";
import manrope from "./fonts/manrope-latin.woff2";
import manropeCyrillic from "./fonts/manrope-cyrillic.woff2";
import mono from "./fonts/jetbrains-mono-latin.woff2";

export const metadata: Metadata = {
  title: "Logistics — Панель управления",
  description: "Логистический дашборд для управления перевозками",
  applicationName: "Logistics",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Logistics",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f9fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  for (const font of [inter, interCyrillic, manrope, manropeCyrillic, mono]) {
    preload(font, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return (
    <html lang="ru" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">
        <PWARegister />
        {children}
      </body>
    </html>
  );
}
