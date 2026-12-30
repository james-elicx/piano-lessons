import type { Metadata } from "next";
import { pageAccount } from "@/lib/server/account";
import { HOLD } from "@/lib/library/first-view";
import "./globals.css";

export const metadata: Metadata = {
  title: "Piano Lessons",
  description: "Turn sheet music into a lesson that listens to your piano.",
  icons: { icon: "/favicon.svg" },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const account = await pageAccount();
  return (
    // `data-account` is read by lib/account/current.ts. HOLD adds an attribute React does not know.
    <html
      lang="en"
      data-account={account ? JSON.stringify(account) : undefined}
      suppressHydrationWarning
    >
      <body>
        <script dangerouslySetInnerHTML={{ __html: HOLD }} />
        {children}
      </body>
    </html>
  );
}
