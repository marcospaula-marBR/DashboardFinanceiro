import { NextResponse } from 'next/server';
import { APP_VERSION, VERSION_DATE, VERSION_CHANGELOG } from '@/version';

export const dynamic = 'force-dynamic';

/**
 * Returns the currently deployed application version without caching so clients can detect new releases.
 */
export async function GET() {
  return NextResponse.json(
    {
      version: APP_VERSION,
      date: VERSION_DATE,
      latestChange: VERSION_CHANGELOG[0] || '',
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    }
  );
}
