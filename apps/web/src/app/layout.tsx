import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'PartsPeddle — Used OEM Auto Parts Marketplace',
  description: 'Find quality OEM auto parts from trusted Mexican junkyards.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
