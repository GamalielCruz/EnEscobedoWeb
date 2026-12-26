import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { esMX } from '@clerk/localizations';
import "./globals.css";
import "mapbox-gl/dist/mapbox-gl.css";
import { ClerkRedirectInterceptor } from "@/components/ClerkRedirectInterceptor";
import { SanityLive } from "@/sanity/lib/live";
import { ChatwootWidget } from "@/components/support/ChatwootWidget";

// Fuente display de la marca: geométrica y de trazo firme. Se usa en la
// línea de estado del conductor ("Buscando solicitudes por tu zona").
const displayFont = Poppins({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ElMenu",
  description:
    "Plataforma digital comunitaria para restaurantes, repartidores y clientes.",
  manifest: "/manifest.json",
  icons: {
    icon: "/favicon.ico",
    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "ElMenu",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Deja que la página llegue hasta los bordes y que env(safe-area-inset-*)
  // tenga valor en la app instalada (PWA). En Safari la barra flotante ya
  // reserva su espacio; en iOS instalado el tab bar necesita el inset.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className={displayFont.variable}>
      <body>
        <ClerkProvider
          localization={esMX}
          signInFallbackRedirectUrl="/"
          signUpFallbackRedirectUrl="/"
        >
          <ClerkRedirectInterceptor>{children}</ClerkRedirectInterceptor>
          <ChatwootWidget />
          <Analytics />
          <SpeedInsights />
        </ClerkProvider>
        <SanityLive />
      </body>
    </html>
  );
}
