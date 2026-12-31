import Link from 'next/link'

export default function HomePage() {
  return (
    <main>
      <section className='home-hero'>
        <div className='home-landscape' aria-hidden='true'>
          <span className='landscape-sun' />
          <span className='landscape-ridge landscape-ridge-back' />
          <span className='landscape-ridge landscape-ridge-middle' />
          <span className='landscape-ridge landscape-ridge-front' />
          <span className='landscape-river' />
          <span className='landscape-botanical botanical-left' aria-hidden='true'><i /><i /><i /></span>
          <span className='landscape-botanical botanical-right' aria-hidden='true'><i /><i /><i /></span>
        </div>
        <div className='home-hero-content'>
          <p className='eyebrow'>THE MUSIC NEVER STOPPED</p>
          <h1>Grateful Dead<br />Setlist Builder</h1>
          <p>Find a performance. Follow the music. Make a show of your own.</p>
          <div className='home-actions'>
            <Link className='btn' href='/explore'>Explore concerts</Link>
            <Link className='home-secondary' href='/builder/studio'>Open the studio <span aria-hidden='true'>→</span></Link>
          </div>
        </div>
      </section>
      <section className='home-paths' aria-label='Explore the music'>
        <div className='home-paths-heading'><p className='eyebrow'>YOUR WAY INTO THE MUSIC</p><h2>Where will you begin?</h2></div>
        <div className='home-paths-list'>
          <Link href='/explore'><span>01 / THE ARCHIVE</span><strong>Find a concert</strong><span>Explore recordings by date, year, or venue <b aria-hidden='true'>↗</b></span></Link>
          <Link href='/explore?mode=songs'><span>02 / THE SONGS</span><strong>Find a performance</strong><span>Search for a song across recordings <b aria-hidden='true'>↗</b></span></Link>
          <Link href='/builder/studio'><span>03 / THE STUDIO</span><strong>Make a setlist</strong><span>Bring your favorite performances together <b aria-hidden='true'>↗</b></span></Link>
        </div>
      </section>
    </main>
  )
}
