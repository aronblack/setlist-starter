import './globals.css'
import type { Metadata } from 'next'
import MainNav from '@/app/components/MainNav'
import PlayerProvider from '@/app/components/PlayerProvider'
import Providers from './providers'

export const metadata: Metadata = {
  title: 'GD Setlists',
  description: 'Explore and build Grateful Dead setlists',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <PlayerProvider>
            <MainNav />
            <div style={{ paddingTop: 8 }}>
              {children}
            </div>
          </PlayerProvider>
        </Providers>
      </body>
    </html>
  )
}
