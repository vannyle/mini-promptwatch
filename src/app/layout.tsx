import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { AppShell, ShellFallback } from "@/components/shell";
import "./globals.css";

const THEME_SCRIPT = `try{var t=localStorage.getItem("mpw-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export const metadata: Metadata = {
  title: { default: "Mini Promptwatch", template: "%s · Mini Promptwatch" },
  description: "Track what AI models say about a brand, and check whether it is true.",
};

async function Shell({ children }: { children: React.ReactNode }) {
  await connection();
  return <AppShell>{children}</AppShell>;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <head>
        {/* Apply a saved Light/Dark choice before paint; without one the system setting decides. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <Suspense fallback={<ShellFallback />}>
          <Shell>{children}</Shell>
        </Suspense>
      </body>
    </html>
  );
}
