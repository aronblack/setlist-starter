export default async function SharePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return (
    <main className='container'>
      <h1>Shared Setlist</h1>
      <p>Slug: {slug}</p>
      <p>This is a read-only view of a public setlist</p>
    </main>
  )
}
