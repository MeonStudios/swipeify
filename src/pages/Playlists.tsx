import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronLeft, ChevronRight, ExternalLink, ListOrdered, LogOut, Shuffle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Screen } from '../components/Screen'
import { Wordmark } from '../components/Wordmark'
import { useLogout } from '../hooks/useLogout'
import { playlistCover } from '../lib/coverArt'
import { musicService } from '../services'
import { useShufflePreference } from '../state/preferences'
import { useSwipeSession } from '../state/SwipeSessionContext'
import { hasSession, isComplete, MAX_MERGED_PLAYLISTS, sessionKey, sessionStats, sessionTitle } from '../state/swipeSession'
import type { Playlist } from '../types/music'

const ease = [0.22, 1, 0.36, 1] as const

const trackLabel = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'track' : 'tracks'}`

function PlaylistCover({ playlist, small = false, className = '' }: { playlist: Playlist; small?: boolean; className?: string }) {
  return (
    <img
      src={playlistCover(playlist)}
      alt=""
      loading="lazy"
      className={`${small ? 'size-12' : 'size-16'} shrink-0 rounded-xl border border-line bg-raised object-cover transition-transform duration-300 ${className}`}
    />
  )
}

/** Up to three covers fanned out, for a session of several playlists. */
function StackedCovers({ playlists }: { playlists: Playlist[] }) {
  if (playlists.length === 1) return <PlaylistCover playlist={playlists[0]} small />
  const shown = playlists.slice(0, 3)
  return (
    <div className="relative size-12 shrink-0">
      {shown.map((playlist, i) => (
        <img
          key={playlist.id}
          src={playlistCover(playlist)}
          alt=""
          className="absolute size-10 rounded-lg border border-ink bg-raised object-cover"
          style={{ left: i * 4, top: i * 4, zIndex: shown.length - i }}
        />
      ))}
    </div>
  )
}

/** Square, so it reads as "pick several" rather than "pick one". */
function SelectBox({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean
  disabled: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="group/box -m-2 grid shrink-0 place-items-center p-2 disabled:opacity-30"
    >
      <span
        className={`grid size-[22px] place-items-center rounded-[5px] border transition-colors ${
          checked
            ? 'border-champagne bg-champagne text-ink'
            : 'border-muted/60 text-transparent group-hover/box:border-champagne group-disabled/box:border-muted/60'
        }`}
      >
        <Check size={15} strokeWidth={3} />
      </span>
    </button>
  )
}

export default function Playlists() {
  const navigate = useNavigate()
  const { state, dispatch } = useSwipeSession()
  const saved = hasSession(state) ? { playlists: state.playlists, ...sessionStats(state) } : null
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Ticked playlists, in the order they were ticked (the merged playlist keeps that order). */
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const logout = useLogout()
  const [shuffle, setShuffle] = useShufflePreference()
  const readable = playlists?.filter((p) => p.readable) ?? []
  const followed = playlists?.filter((p) => !p.readable) ?? []
  const selected = selectedIds
    .map((id) => readable.find((p) => p.id === id))
    .filter((p): p is Playlist => !!p)
  const selecting = selected.length > 0
  const selectionFull = selected.length >= MAX_MERGED_PLAYLISTS
  const selectedTracks = selected.reduce((sum, p) => sum + p.trackCount, 0)

  useEffect(() => {
    let cancelled = false
    musicService
      .getPlaylists()
      .then((result) => !cancelled && setPlaylists(result))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Something went wrong'))
    return () => {
      cancelled = true
    }
  }, [])

  function resume() {
    if (!hasSession(state)) return
    navigate(isComplete(state) ? '/results' : `/swipe/${sessionKey(state.playlists)}`)
  }

  function toggle(playlist: Playlist) {
    setSelectedIds((ids) =>
      ids.includes(playlist.id)
        ? ids.filter((id) => id !== playlist.id)
        : ids.length < MAX_MERGED_PLAYLISTS
          ? [...ids, playlist.id]
          : ids,
    )
  }

  function start(chosen: Playlist[]) {
    const key = sessionKey(chosen)
    if (saved && sessionKey(saved.playlists) === key) return resume()
    if (
      saved &&
      saved.kept + saved.skipped > 0 &&
      !window.confirm(
        `Start “${sessionTitle(chosen)}”? Your progress on “${sessionTitle(saved.playlists)}” will be discarded.`,
      )
    ) {
      return
    }
    dispatch({ type: 'reset' })
    navigate(`/swipe/${key}`)
  }

  return (
    <Screen>
      <header className="flex items-center justify-between">
        <Link to="/" aria-label="Back" className="-ml-2 grid size-9 place-items-center rounded-full text-muted hover:text-cream">
          <ChevronLeft size={20} />
        </Link>
        <Wordmark />
        <button
          type="button"
          onClick={logout}
          aria-label="Log out of Spotify"
          title="Log out"
          className="-mr-2 grid size-9 place-items-center rounded-full text-muted hover:text-cream"
        >
          <LogOut size={17} />
        </button>
      </header>

      <section className="mt-10">
        <p className="eyebrow">Step one</p>
        <h1 className="mt-3 font-serif text-4xl leading-tight font-light tracking-tight">
          Choose your <em className="text-champagne">playlists</em>
        </h1>
        <p className="mt-3 text-sm text-muted">
          Tap one to clean it up, or tick several to merge them into one. Nothing changes in the originals.
        </p>
        {saved && (
          <button
            type="button"
            onClick={resume}
            className="group mt-6 flex w-full items-center gap-4 rounded-2xl border border-champagne/40 bg-surface p-3 pr-4 text-left transition-colors hover:border-champagne"
          >
            <StackedCovers playlists={saved.playlists} />
            <div className="min-w-0 flex-1">
              <p className="eyebrow text-champagne">Continue where you left off</p>
              <p className="mt-1 truncate text-[15px] text-cream">{sessionTitle(saved.playlists)}</p>
              <p className="mt-0.5 text-xs tabular-nums text-muted">
                {saved.unseen === 0
                  ? `All ${saved.total.toLocaleString()} reviewed · ${saved.kept.toLocaleString()} kept`
                  : `${(saved.kept + saved.skipped).toLocaleString()} / ${saved.total.toLocaleString()} reviewed · ${saved.kept.toLocaleString()} kept`}
              </p>
            </div>
            <ChevronRight size={18} className="shrink-0 text-champagne transition-transform group-hover:translate-x-0.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setShuffle(!shuffle)}
          aria-pressed={shuffle}
          title={shuffle ? 'Songs come in random order. Click for playlist order.' : 'Songs come in playlist order. Click to shuffle.'}
          className="mt-5 flex items-center gap-2 rounded-full border border-line py-1.5 pr-3.5 pl-3 text-xs text-muted transition-colors hover:border-champagne/60 hover:text-cream"
        >
          {shuffle ? <Shuffle size={13} className="text-champagne" /> : <ListOrdered size={13} />}
          {shuffle ? 'Shuffled order' : 'Playlist order'}
        </button>
      </section>

      <ul className="mt-8 divide-y divide-line border-y border-line">
        {error && <li className="py-6 text-sm text-muted">{error}</li>}

        {!playlists &&
          !error &&
          Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex animate-pulse items-center gap-4 py-4">
              <div className="size-16 rounded-xl bg-raised" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-2/3 rounded bg-raised" />
                <div className="h-3 w-1/3 rounded bg-raised" />
              </div>
            </li>
          ))}

        {readable.map((playlist, i) => {
          const empty = playlist.trackCount === 0
          const checked = selectedIds.includes(playlist.id)
          return (
            <motion.li
              key={playlist.id}
              className="flex items-center gap-3"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: Math.min(i, 10) * 0.05, ease }}
            >
              <SelectBox
                checked={checked}
                disabled={empty || (selectionFull && !checked)}
                label={`Select ${playlist.name}`}
                onToggle={() => toggle(playlist)}
              />
              <button
                type="button"
                // While picking several, a tap ticks the row instead of starting it.
                onClick={() => (selecting ? toggle(playlist) : start([playlist]))}
                disabled={empty || (selecting && selectionFull && !checked)}
                className="group flex min-w-0 flex-1 items-center gap-4 py-4 text-left disabled:opacity-50"
              >
                <PlaylistCover playlist={playlist} className="group-hover:scale-[1.03]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-serif text-xl tracking-tight text-cream">{playlist.name}</p>
                  <p className="mt-0.5 truncate text-xs text-muted">
                    {trackLabel(playlist.trackCount)}
                    {playlist.description && ` · ${playlist.description}`}
                  </p>
                </div>
                {!selecting && (
                  <ChevronRight
                    size={18}
                    className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-champagne"
                  />
                )}
              </button>
            </motion.li>
          )
        })}
      </ul>

      {followed.length > 0 && (
        <motion.section
          className="mt-12"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.3, ease }}
        >
          <p className="eyebrow">Followed</p>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Spotify only lets apps read playlists you own. To swipe one of these, open it in Spotify and choose{' '}
            <span className="text-cream">⋯ → Add to other playlist → New playlist</span>. The copy will appear above.
          </p>
          <ul className="mt-4 divide-y divide-line border-y border-line" aria-label="Followed playlists">
            {followed.map((playlist) => (
              <li key={playlist.id} className="flex items-center gap-4 py-3 opacity-45">
                <PlaylistCover playlist={playlist} small />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] text-cream">{playlist.name}</p>
                  <p className="mt-0.5 truncate text-xs text-muted">By {playlist.ownerName}</p>
                </div>
                <a
                  href={playlist.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open ${playlist.name} in Spotify`}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:text-cream"
                >
                  <ExternalLink size={15} />
                </a>
              </li>
            ))}
          </ul>
        </motion.section>
      )}

      <AnimatePresence>
        {selecting && (
          <motion.div
            className="sticky bottom-0 -mx-5 mt-auto bg-gradient-to-t from-ink via-ink to-transparent px-5 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.3, ease }}
          >
            <p className="mb-3 flex items-center justify-between text-xs text-muted">
              <span className="tabular-nums">
                {selectionFull
                  ? `That’s the maximum of ${MAX_MERGED_PLAYLISTS}`
                  : `Up to ${trackLabel(selectedTracks)}, duplicates removed`}
              </span>
              <button type="button" onClick={() => setSelectedIds([])} className="transition-colors hover:text-cream">
                Clear
              </button>
            </p>
            <button
              type="button"
              onClick={() => start(selected)}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-champagne py-4 text-[15px] font-medium text-ink transition-colors hover:bg-cream"
            >
              <span className="truncate">
                {selected.length === 1 ? `Swipe “${selected[0].name}”` : `Swipe ${selected.length} playlists together`}
              </span>
              <ChevronRight size={17} className="shrink-0" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </Screen>
  )
}
