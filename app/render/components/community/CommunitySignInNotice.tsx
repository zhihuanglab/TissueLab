import React from 'react'
import { LogIn } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useSignupModal } from '@/store/zustand/store'

/**
 * Shown while signed out where community content would be. `compact` is a
 * one-line banner above content that still works signed out.
 */
export default function CommunitySignInNotice({ what, compact = false }: { what: string; compact?: boolean }) {
  const setSignupModalOpen = useSignupModal((s) => s.setSignupModalOpen)
  const signIn = (
    <Button size="sm" variant={compact ? 'outline' : 'default'} onClick={() => setSignupModalOpen(true)}>
      Sign in
    </Button>
  )
  if (compact) {
    return (
      <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
        <span>{what}</span>
        {signIn}
      </div>
    )
  }
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border px-6 py-12 text-center">
      <LogIn className="mb-3 h-10 w-10 text-muted-foreground/60" />
      <div className="text-sm font-medium text-foreground">Sign in to use the community</div>
      <div className="mt-1 text-sm text-muted-foreground">{what}</div>
      <div className="mt-4">{signIn}</div>
    </div>
  )
}
