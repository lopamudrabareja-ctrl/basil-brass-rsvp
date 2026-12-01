import './globals.css';

export const metadata = { title: 'Basil & Brass RSVP Agent', description: 'Automated event RSVPs by email' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
