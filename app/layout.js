export const metadata = { title: 'Basil & Brass RSVP Agent', description: 'Automated event RSVPs by email' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#faf8f3', color: '#1c2a1f' }}>{children}</body>
    </html>
  );
}
