import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown, ChevronLeft, ExternalLink, Heart, Loader2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { Screen } from '../components/Screen'
import { Wordmark } from '../components/Wordmark'
import { playlistCover } from '../lib/coverArt'
import { musicService } from '../services'
import { canAddTo, PlaylistSaveError, type SaveProgress } from '../services/musicService'
import { clearSession } from '../state/sessionStore'
import {
  hasSession,
  isComplete,
  keptTracks,
  MAX_PLAYLIST_NAME,
  sessionKey,
  sessionStats,
  skippedTracks,
  suggestedPlaylistName,
} from '../state/swipeSession'
import { useSwipeSession } from '../state/SwipeSessionContext'
import type { Playlist, SavedPlaylist, Track } from '../types/music'

const ease = [0.22, 1, 0.36, 1] as const

/** Save the selection as a new playlist, or add it to one the user already has. */
type SaveMode = 'new' | 'existing'

const trackLabel = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'track' : 'tracks'}`

/** Spotify lists images largest first; the smallest is plenty for a 48px thumbnail. */
const thumbnail = (track: Track) => track.album.images.at(-1)?.url

export default function Results() {
  const navigate = useNavigate()
  const { state, dispatch } = useSwipeSession()
  /** Empty means "use the suggested name" shown as the placeholder. */
  const [name, setName] = useState('')
  const [mode, setMode] = useState<SaveMode>('new')
  /** Playlists the selection can be added to; null until loaded. */
  const [targets, setTargets] = useState<Playlist[] | null>(null)
  const [targetsError, setTargetsError] = useState<string | null>(null)
  const [targetId, setTargetId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<SavedPlaylist | null>(null)
  const [error, setError] = useState<string | null>(null)
  /**
   * Set when a save failed after the playlist was created. Retrying adds the
   * missing tracks to that playlist, so the selection is locked meanwhile.
   */
  const [partial, setPartial] = useState<SaveProgress | null>(null)
  const [showSkipped, setShowSkipped] = useState(false)

  // Load the user's playlists the first time they choose to add to an existing one.
  const wantTargets = mode === 'existing' && targets === null && targetsError === null
  useEffect(() => {
    if (!wantTargets) return
    let cancelled = false
    musicService
      .getPlaylists()
      .then((all) => !cancelled && setTargets(all.filter(canAddTo)))
      .catch((e: unknown) => !cancelled && setTargetsError(e instanceof Error ? e.message : 'Could not load your playlists'))
    return () => {
      cancelled = true
    }
  }, [wantTargets])

  if (!hasSession(state)) return <Navigate to="/playlists" replace />

  const swipePath = `/swipe/${sessionKey(state.playlists)}`
  const suggestedName = suggestedPlaylistName(state.playlists)
  const kept = keptTracks(state)
  const skipped = skippedTracks(state)
  const stats = sessionStats(state)
  const target = targets?.find((p) => p.id === targetId) ?? null
  const canCreate = kept.length > 0 && !creating && (mode === 'new' || target !== null)
  const locked = partial !== null || creating

  async function create() {
    if (!canCreate) return
    setCreating(true)
    setError(null)
    try {
      const uris = kept.map((t) => t.uri)
      const resume = partial ?? undefined
      setCreated(
        mode === 'existing' && target
          ? await musicService.addToPlaylist(target, uris, resume)
          : await musicService.createPlaylist(name.trim() || suggestedName, uris, resume),
      )
      setPartial(null)
      // Done: a reload must not offer to create the same playlist again.
      clearSession()
    } catch (e) {
      if (e instanceof PlaylistSaveError) setPartial(e.progress)
      setError(e instanceof Error ? e.message : 'Could not save to the playlist')
    } finally {
      setCreating(false)
    }
  }

  function swipeAgain() {
    dispatch({ type: 'restart' })
    navigate(swipePath)
  }

  function startOver() {
    dispatch({ type: 'reset' })
    navigate('/playlists')
  }

  if (created) {
    return (
      <Screen>
        <header className="flex justify-center">
          <Wordmark />
        </header>
        <motion.section
          className="flex flex-1 flex-col items-center justify-center text-center"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease }}
        >
          <motion.div
            className="grid size-16 place-items-center rounded-full bg-champagne text-ink"
            initial={{ scale: 0.6 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.15 }}
          >
            <Check size={28} strokeWidth={2} />
          </motion.div>
          <p className="eyebrow mt-8">{mode === 'existing' ? 'Added to playlist' : 'Playlist created'}</p>
          <h1 className="mt-3 font-serif text-4xl leading-tight font-light tracking-tight">{created.name}</h1>
          <p className="mt-3 text-sm text-muted">
            {mode === 'existing' ? `${trackLabel(created.trackCount)} added` : trackLabel(created.trackCount)}
            {created.alreadyThere > 0 && ` · ${created.alreadyThere} already in it`}
          </p>
          <p className="mt-6 max-w-[30ch] text-xs text-muted/80">
            {mode === 'existing'
              ? 'Songs the playlist already had were left out, so nothing appears twice.'
              : 'Saved as a private playlist in your Spotify library.'}
          </p>
        </motion.section>
        <div className="flex flex-col gap-3">
          <a
            href={created.url}
            target="_blank"
            rel="noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-full bg-champagne py-4 text-[15px] font-medium text-ink transition-colors hover:bg-cream"
          >
            Open in Spotify
            <ExternalLink size={16} />
          </a>
          <button
            type="button"
            onClick={startOver}
            className="w-full rounded-full border border-line py-4 text-[15px] text-cream transition-colors hover:border-champagne hover:text-champagne"
          >
            Swipe another playlist
          </button>
        </div>
      </Screen>
    )
  }

  return (
    <Screen>
      <header className="flex items-center justify-between">
        <Link
          to={swipePath}
          aria-label="Back to swiping"
          className="-ml-2 grid size-9 place-items-center rounded-full text-muted hover:text-cream"
        >
          <ChevronLeft size={20} />
        </Link>
        <Wordmark />
        <span className="size-9" />
      </header>

      <section className="mt-10">
        <p className="eyebrow">Your selection</p>
        <h1 className="mt-3 font-serif text-4xl leading-tight font-light tracking-tight">
          <em className="text-champagne">{kept.length}</em> {kept.length === 1 ? 'track' : 'tracks'} kept
        </h1>
        <p className="mt-2 text-sm text-muted">
          {stats.skipped} skipped
          {!isComplete(state) && stats.unseen > 0 && ` · ${stats.unseen} not reviewed`}
          {state.duplicates > 0 &&
            ` · ${state.duplicates} ${state.duplicates === 1 ? 'duplicate' : 'duplicates'} merged`}
        </p>
      </section>

      <div role="radiogroup" aria-label="Where to save" className="mt-8 grid grid-cols-2 rounded-full border border-line p-1">
        {(['new', 'existing'] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={mode === option}
            disabled={locked}
            onClick={() => setMode(option)}
            className={`rounded-full py-2 text-[13px] transition-colors disabled:cursor-not-allowed ${
              mode === option ? 'bg-raised text-cream' : 'text-muted enabled:hover:text-cream'
            }`}
          >
            {option === 'new' ? 'New playlist' : 'Existing playlist'}
          </button>
        ))}
      </div>

      {mode === 'new' ? (
        <label className="mt-6 block">
          <span className="eyebrow">Playlist name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={locked}
            maxLength={MAX_PLAYLIST_NAME}
            className="mt-2 w-full border-b border-line bg-transparent pb-2 font-serif text-2xl tracking-tight text-cream outline-none transition-colors placeholder:text-muted/50 focus:border-champagne"
            placeholder={suggestedName}
          />
          {!name.trim() && !locked && (
            <span className="mt-2 block text-xs text-muted/70">Leave empty to use the name shown.</span>
          )}
        </label>
      ) : (
        <TargetPicker
          targets={targets}
          error={targetsError}
          selectedId={targetId}
          locked={locked}
          onSelect={setTargetId}
          onRetry={() => setTargetsError(null)}
        />
      )}

      <ul className="mt-6 flex-1">
        <AnimatePresence initial={false}>
          {kept.map((track) => (
            <motion.li
              key={track.id}
              layout
              exit={{ opacity: 0, x: -24, transition: { duration: 0.25 } }}
              transition={{ duration: 0.35, ease }}
              className="flex items-center gap-4 border-b border-line py-3"
            >
              <TrackRow track={track} />
              {!locked && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'changeDecision', trackId: track.id, decision: 'skip' })}
                  aria-label={`Remove ${track.name}`}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-raised hover:text-cream"
                >
                  <X size={16} />
                </button>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
        {kept.length === 0 && (
          <li className="flex flex-col items-center gap-4 py-10 text-center text-sm text-muted">
            {isComplete(state) ? (
              <>
                <p>Nothing kept. Give it another listen, or try something different.</p>
                <button type="button" onClick={swipeAgain} className="text-champagne hover:text-cream">
                  Swipe {state.playlists.length > 1 ? 'these playlists' : 'this playlist'} again
                </button>
                <button type="button" onClick={startOver} className="hover:text-cream">
                  Choose other playlists
                </button>
              </>
            ) : (
              <>
                <p>Nothing kept yet.</p>
                <Link to={swipePath} className="text-champagne hover:text-cream">
                  Back to swiping
                </Link>
              </>
            )}
          </li>
        )}
      </ul>

      {skipped.length > 0 && !locked && (
        <section className="mt-8">
          <button
            type="button"
            onClick={() => setShowSkipped((open) => !open)}
            aria-expanded={showSkipped}
            className="flex w-full items-center justify-between text-left text-sm text-muted transition-colors hover:text-cream"
          >
            <span>
              {skipped.length} skipped {skipped.length === 1 ? 'track' : 'tracks'} · changed your mind?
            </span>
            <ChevronDown size={16} className={`transition-transform ${showSkipped ? 'rotate-180' : ''}`} />
          </button>
          {showSkipped && (
            <ul className="mt-2">
              {skipped.map((track) => (
                <li key={track.id} className="flex items-center gap-4 border-b border-line py-3">
                  <TrackRow track={track} />
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'changeDecision', trackId: track.id, decision: 'keep' })}
                    aria-label={`Keep ${track.name}`}
                    className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-raised hover:text-champagne"
                  >
                    <Heart size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-ink via-ink to-transparent px-5 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {error && (
          <p role="alert" className="mb-3 text-center text-xs text-red-300">
            {partial
              ? `Saved ${trackLabel(partial.added)} to “${partial.playlist.name}” before an error: ${error} Try again to add the rest.`
              : error}
          </p>
        )}
        <button
          type="button"
          onClick={create}
          disabled={!canCreate}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-champagne py-4 text-[15px] font-medium text-ink transition-colors hover:bg-cream disabled:opacity-40"
        >
          {creating && <Loader2 size={17} className="animate-spin" />}
          {creating
            ? partial || mode === 'existing'
              ? 'Adding tracks…'
              : 'Creating playlist…'
            : partial
              ? 'Add the remaining tracks'
              : mode === 'existing'
                ? target
                  ? `Add to “${target.name}”`
                  : 'Choose a playlist'
                : 'Create playlist'}
        </button>
      </div>
    </Screen>
  )
}

/** The user's own and collaborative playlists, to pick one to add the selection to. */
function TargetPicker({
  targets,
  error,
  selectedId,
  locked,
  onSelect,
  onRetry,
}: {
  targets: Playlist[] | null
  error: string | null
  selectedId: string | null
  locked: boolean
  onSelect: (id: string) => void
  onRetry: () => void
}) {
  return (
    <section className="mt-6">
      <p className="eyebrow">Add to</p>
      {error ? (
        <div role="alert" className="mt-3 text-sm text-red-300">
          {error}{' '}
          <button type="button" onClick={onRetry} className="text-champagne hover:text-cream">
            Try again
          </button>
        </div>
      ) : targets === null ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted">
          <Loader2 size={15} className="animate-spin" /> Loading your playlists…
        </p>
      ) : targets.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          You have no playlists of your own to add to yet. Create a new one instead.
        </p>
      ) : (
        <>
          <ul role="radiogroup" aria-label="Playlist to add to" className="mt-2 max-h-72 overflow-y-auto border-y border-line">
            {targets.map((playlist) => {
              const checked = playlist.id === selectedId
              return (
                <li key={playlist.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    disabled={locked && !checked}
                    onClick={() => !locked && onSelect(playlist.id)}
                    className="flex w-full items-center gap-3 border-b border-line py-2.5 text-left transition-colors last:border-b-0 enabled:hover:text-champagne disabled:opacity-40"
                  >
                    <img
                      src={playlistCover(playlist)}
                      alt=""
                      loading="lazy"
                      className="size-10 shrink-0 rounded-lg border border-line bg-raised object-cover"
                    />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[15px] ${checked ? 'text-champagne' : 'text-cream'}`}>
                        {playlist.name}
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {trackLabel(playlist.trackCount)}
                        {playlist.ownerName !== 'You' && ` · with ${playlist.ownerName}`}
                      </span>
                    </span>
                    <span
                      className={`grid size-5 shrink-0 place-items-center rounded-full border ${
                        checked ? 'border-champagne bg-champagne text-ink' : 'border-muted/60 text-transparent'
                      }`}
                    >
                      <Check size={12} strokeWidth={3} />
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-xs text-muted/70">Songs already in the playlist are skipped, so nothing is added twice.</p>
        </>
      )}
    </section>
  )
}

function TrackRow({ track }: { track: Track }) {
  return (
    <>
      <img
        src={thumbnail(track)}
        alt=""
        loading="lazy"
        className="size-12 shrink-0 rounded-lg border border-line object-cover"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] text-cream">{track.name}</p>
        <p className="truncate text-xs text-muted">{track.artists.map((a) => a.name).join(', ')}</p>
      </div>
    </>
  )
}
