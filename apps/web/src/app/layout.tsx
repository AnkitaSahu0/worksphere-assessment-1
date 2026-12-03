import type { Metadata } from 'next';
import { QueryProvider } from '@/lib/query-provider';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'WorkSphere — Multi-Tenant Project & Workflow Platform',
    template: '%s · WorkSphere',
  },
  description:
    'Role-isolated SaaS platform for organizations to plan projects, coordinate delivery, and audit governance.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
