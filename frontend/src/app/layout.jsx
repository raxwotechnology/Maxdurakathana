import './globals.css';
import ClientProviders from '../components/ClientProviders';
import AppLayout from '../components/AppLyout';

export const metadata = {
  title: 'MAX දුරකථන - Premium Mobile Devices & POS System',
  description: 'Enterprise Mobile Retail, POS Billing, Inventory, Repair and Multi-role Management System',
  icons: {
    icon: '/favicon.png?v=3',
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&family=Outfit:wght@300;400;500;600;700;800;900&family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&family=Poppins:wght@300;400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased bg-slate-50 text-slate-900 overflow-x-hidden min-h-screen" suppressHydrationWarning>
        <ClientProviders>
          <AppLayout>{children}</AppLayout>
        </ClientProviders>
      </body>
    </html>
  );
}
