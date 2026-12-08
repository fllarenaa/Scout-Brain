import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { ScoutProvider } from "@/lib/scout";
import "./globals.css";

export const metadata: Metadata = {
  title: "Scout Brain",
  description: "Your knowledge, everywhere.",
  icons: { icon: "/icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F6F8" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0D12" },
  ],
};

// Applies the saved/system theme before paint to avoid a flash.
const themeScript = `(function(){try{var t=localStorage.getItem('scout.theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <ScoutProvider>{children}</ScoutProvider>
        <Toaster position="bottom-right" toastOptions={{ className: "!font-sans !text-[13px]" }} />
      </body>
    </html>
  );
}
