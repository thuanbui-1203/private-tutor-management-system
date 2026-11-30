import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import { Providers } from '@/components/session';
import './globals.css';
import './pages.css';

const font = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-be-vietnam',
});

export const metadata: Metadata = {
  title: {
    default: 'TimGiaSu: tìm gia sư theo môn, nơi học, học phí và lịch',
    template: '%s · TimGiaSu',
  },
  description:
    'Trung tâm gia sư TimGiaSu: tìm lớp và gia sư đã được xác minh theo môn, nơi học, học phí niêm yết và lịch rảnh của em; theo dõi lịch học, bài tập, điểm và học phí.',
  applicationName: 'TimGiaSu',
};

export const viewport: Viewport = { themeColor: '#1a1446', colorScheme: 'light' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={font.variable}>
      <body>
        <a className="skip-link" href="#main">
          Bỏ qua menu, đến nội dung
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
