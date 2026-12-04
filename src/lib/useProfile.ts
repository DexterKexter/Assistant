'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Profile, UserRole } from '@/types/database'

let cachedProfile: Profile | null = null
let fetchPromise: Promise<Profile | null> | null = null

function doFetch(): Promise<Profile | null> {
  const supabase = createClient()
  return supabase.auth.getSession().then(({ data: { session } }) => {
    const user = session?.user
    if (!user) return null
    return supabase
      .from('profiles')
      .select('id, role, full_name, phone, email, onboarding_completed, created_at, updated_at')
      .eq('id', user.id)
      .single()
      .then(({ data }) => {
        const p = data as Profile | null
        // «Смотреть как»: an admin can view the site as another role. Only the screen changes (menus, buttons);
        // the real role in the database stays admin, so the data shown is still the admin's.
        const v = viewAs()
        return p && p.role === 'admin' && v ? { ...p, role: v } : p
      })
  })
}

const VIEW_AS = 'view_as_role'
export function viewAs(): UserRole | null {
  try { return (localStorage.getItem(VIEW_AS) as UserRole | null) || null } catch { return null }
}
export function setViewAs(role: UserRole | null) {
  try { if (role && role !== 'admin') localStorage.setItem(VIEW_AS, role); else localStorage.removeItem(VIEW_AS) } catch {}
}

export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(cachedProfile)
  const [loading, setLoading] = useState(!cachedProfile)

  useEffect(() => {
    if (cachedProfile) {
      setProfile(cachedProfile)
      setLoading(false)
      return
    }
    if (!fetchPromise) fetchPromise = doFetch()
    fetchPromise.then((p) => {
      cachedProfile = p
      setProfile(p)
      setLoading(false)
    })
  }, [])

  const hasRole = (...roles: UserRole[]) => !!profile && roles.includes(profile.role)

  const refresh = async () => {
    cachedProfile = null
    fetchPromise = doFetch()
    const p = await fetchPromise
    cachedProfile = p
    setProfile(p)
  }

  return { profile, loading, hasRole, refresh }
}

/** Invalidate cache (e.g. after role change) */
export function invalidateProfileCache() {
  cachedProfile = null
  fetchPromise = null
}
