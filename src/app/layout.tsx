import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#0b0a0f",
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Money Log Plus",
  description:
    "Controle financeiro pessoal com calendário, cartões, categorias e orçamento diário",
  applicationName: "Money Log Plus",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Money Log Plus",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/ml-favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/ml-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/ml-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/ml-apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/ml-favicon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-background text-foreground">
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
