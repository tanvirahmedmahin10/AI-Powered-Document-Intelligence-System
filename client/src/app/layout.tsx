import type { Metadata } from 'next';
import { AuthGuard } from '@/components/AuthGuard';
import { Navbar } from '@/components/Navbar';
import './globals.css';

export const metadata: Metadata = {
  title: 'DocIntel AI — Document Intelligence System',
  description: 'AI-powered invoice extraction, validation, cross-verification, and search',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Navbar />
        <main className="mx-auto max-w-6xl px-4 py-6">
          <AuthGuard>{children}</AuthGuard>
        </main>
      </body>
    </html>
  );
}
