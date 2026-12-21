import './globals.css'
import type { Metadata } from 'next'
import MainNav from '@/app/components/MainNav'
import PlayerProvider from '@/app/components/PlayerProvider'
import PlaybackProvider from '@/app/components/PlaybackProvider'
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
            <PlaybackProvider>
              <MainNav />
              <div style={{ paddingTop: 8 }}>
                {children}
              </div>
            </PlaybackProvider>
          </PlayerProvider>
        </Providers>
      </body>
    </html>
  )
}
