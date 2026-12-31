'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import AuthButton from '@/app/components/AuthButton'

function NavLink({ href, label, onNavigate }: { href: string; label: string; onNavigate: () => void }) {
  const pathname = usePathname()
  const active = pathname === href || pathname.startsWith(href + '/')
  return <Link className='site-nav-link' href={href} aria-current={active ? 'page' : undefined} onClick={onNavigate}>{label}</Link>
}

function Navigation() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <header className='site-header'>
      <nav className='site-nav' aria-label='Main navigation'>
        <Link href='/' className='site-brand' onClick={close}><span>GRATEFUL DEAD</span><strong>Setlist Builder</strong></Link>
        <button className='site-menu-toggle' type='button' aria-expanded={open} aria-controls='site-links' onClick={() => setOpen(!open)}>Menu</button>
        <div id='site-links' className='site-nav-links' data-open={open}>
          <NavLink href='/explore' label='Explore' onNavigate={close} />
          <NavLink href='/builder/studio' label='Studio' onNavigate={close} />
          <NavLink href='/setlists' label='My Setlists' onNavigate={close} />
          <NavLink href='/profile' label='Profile' onNavigate={close} />
          <AuthButton />
        </div>
      </nav>
    </header>
  )
}

export default function MainNav() {
  const pathname = usePathname()
  return <Navigation key={pathname} />
}