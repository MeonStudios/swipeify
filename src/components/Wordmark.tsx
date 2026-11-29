import { Link } from 'react-router'

/** The Swipeify logo. Links back to the playlist selection screen unless `link` is false. */
export function Wordmark({ className = '', link = true }: { className?: string; link?: boolean }) {
  const classes = `font-serif text-lg tracking-tight text-cream ${className}`
  const content = (
    <>
      Swipe<em className="text-champagne">ify</em>
    </>
  )
  if (!link) return <span className={classes}>{content}</span>
  return (
    <Link to="/playlists" aria-label="Swipeify, back to playlists" className={classes}>
      {content}
    </Link>
  )
}
