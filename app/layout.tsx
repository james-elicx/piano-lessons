import type { Metadata } from "next";
import { pageAccount } from "@/lib/server/account";
import "./globals.css";

export const metadata: Metadata = {
  title: "Piano Lessons",
  description: "Turn sheet music into a lesson that listens to your piano.",
  icons: { icon: "/favicon.svg" },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const account = await pageAccount();
  return (
    // Read by lib/account/current.ts.
    <html lang="en" data-account={account ? JSON.stringify(account) : undefined}>
      <body>{children}</body>
    </html>
  );
}
