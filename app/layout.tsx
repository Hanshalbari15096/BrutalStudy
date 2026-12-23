import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "katex/dist/katex.min.css";
import { MotionProvider } from "@/components/MotionProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000");

const siteDescription =
  "Focused AI study workspace powered by Next.js 15, Vercel AI SDK, and OmniRoute.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "BrutalStudy — AI Study Workspace",
  description: siteDescription,
  applicationName: "BrutalStudy",
  openGraph: {
    title: "BrutalStudy — AI Study Workspace",
    description: siteDescription,
    url: "/",
    siteName: "BrutalStudy",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1344,
        height: 756,
        alt: "BrutalStudy AI Study Workspace showing Doubt Solver, focus timer, and connected OpenCode models",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "BrutalStudy — AI Study Workspace",
    description: siteDescription,
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#EBF2E5",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=Patrick+Hand&display=swap"
          rel="stylesheet"
        />
        <link
          rel="icon"
          type="image/png"
          href="/logos/brutalstudy-lizard-favicon.png"
        />
      </head>
      <body className="min-h-dvh bg-canvas text-ink font-sans antialiased selection:bg-[#E9F3E4] selection:text-[#4D6943]">
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
