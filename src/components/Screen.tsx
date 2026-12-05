import type { ReactNode } from 'react'

/** Mobile-first page column, centered on larger screens. */
export function Screen({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <main
      className={`mx-auto flex min-h-full w-full max-w-md flex-col px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] ${className}`}
    >
      {children}
    </main>
  )
}
