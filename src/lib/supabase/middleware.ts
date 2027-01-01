import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
  if (['/privacy', '/en', '/api/cargo-request'].includes(request.nextUrl.pathname)) return NextResponse.next({ request })
  // Loading sheet link for the sender: no login, the token in the URL is the access (checked in the page and the route).
  if (/^\/(api\/)?load\/[0-9a-f]{32}(\/parse)?$/.test(request.nextUrl.pathname)) return NextResponse.next({ request })
  // No session on these: the webhook verifies Meta's signature itself, support-tickets checks its own secret, the notify job only drains its own queue.
  if (['/api/whatsapp/webhook', '/api/telegram/webhook', '/api/crm/notify', '/api/telegram/customs-stage', '/api/telegram/release-remind', '/api/telegram/customs-daily', '/api/telegram/papers-daily', '/api/telegram/auto-daily', '/api/telegram/requests-daily', '/api/telegram/tracking-daily', '/api/support-tickets'].includes(request.nextUrl.pathname)) return NextResponse.next({ request })

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Use getSession() instead of getUser() — reads cookie only, no HTTP round-trip.
  // Server components still use getUser() for true validation on sensitive actions.
  const { data: { session } } = await supabase.auth.getSession()
  const user = session?.user

  if (
    !user &&
    !request.nextUrl.pathname.startsWith('/login') &&
    !request.nextUrl.pathname.startsWith('/register') &&
    request.nextUrl.pathname !== '/'
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  if (user && (request.nextUrl.pathname === '/login' || request.nextUrl.pathname === '/register')) {
    const url = request.nextUrl.clone()
    url.pathname = '/dashboard'
    return NextResponse.redirect(url)
  }

  // Admin check moved to the page to keep middleware fast.
  return supabaseResponse
}
