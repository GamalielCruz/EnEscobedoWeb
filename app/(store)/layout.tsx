import type { Metadata } from "next";
import { Suspense } from "react";
import { Header } from "@/components/Header";
import { MobileTabBar } from "@/components/MobileTabBar";
import { draftMode } from "next/headers";
import { VisualEditing } from "next-sanity";
import { DisableDraftMode } from "@/components/DisableDraftMode";
import Footer from "./Footer";
import CookieConsent from "@/components/cookie-consent";
import HydrationErrorSuppressor from "@/components/HydrationErrorSuppressor";
import { getPublicBaseUrl } from "@/lib/urls";

export const metadata: Metadata = {
  title: "ElMenu",
  description: "Tu Menu en línea.",
  metadataBase: new URL(getPublicBaseUrl()),
  openGraph: {
    title: "En Escobedo | Plaza en linea",
    description: "Tu Menu en línea.",
    images: ["/open.png"],
    url: getPublicBaseUrl(),
  },
};

export default async function StoreLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <HydrationErrorSuppressor />
      {(await draftMode()).isEnabled && (
        <>
          <DisableDraftMode />
          <VisualEditing />
        </>
      )}
      <main>
        <Suspense fallback={null}>
          <Header />
        </Suspense>
        {children}
      </main>
      <Footer />
      <Suspense fallback={null}>
        <MobileTabBar />
      </Suspense>
      <CookieConsent variant="mini"/>
    </>
  );
}
