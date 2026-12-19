import './globals.css';
import './management.css';

export const metadata = {
  title: 'Edulari · Agent Control',
  description: 'Private control panel for Edulari AI instructor agents',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
