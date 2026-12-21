import { NextRequest, NextResponse } from 'next/server'
import { getArchiveItem } from '@/lib/archive/item-service'

const noStoreHeaders = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  let identifier: string | null
  try {
    identifier = new URL(req.url).searchParams.get('id')
  } catch {
    return NextResponse.json(
      { error: { code: 'internal_error', message: 'Unable to process this request' } },
      { status: 500, headers: noStoreHeaders }
    )
  }

  const result = await getArchiveItem(identifier)
  if (!result.ok) {
    return NextResponse.json(
      { error: { code: result.code, message: result.message } },
      { status: result.status, headers: noStoreHeaders }
    )
  }

  const { recording, availability, tracks } = result
  return NextResponse.json({ recording, availability, tracks }, { headers: noStoreHeaders })
}
