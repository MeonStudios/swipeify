import { LIKED_SONGS_ID, type Playlist, type SavedPlaylist } from '../../types/music'
import { canAddTo, PlaylistSaveError, type MusicService } from '../musicService'
import { SpotifyApiError, type SpotifyClient } from './client'
import { likedSongsPlaylist, mapPlaylist, toPlayableTracks, type RawEntry, type RawPlaylist } from './mapping'

/** Largest page size Spotify allows for playlist items and saved tracks. */
const PAGE_SIZE = 50
/** Spotify accepts at most 100 URIs per "add items" request. */
const ADD_BATCH_SIZE = 100

const itemsPath = (playlistId: string) => `/playlists/${encodeURIComponent(playlistId)}/items`

export function createSpotifyMusicService(client: SpotifyClient): MusicService {
  let currentUserId: Promise<string> | null = null
  const userId = () => {
    currentUserId ??= client.request<{ id: string }>('/me').then((me) => me.id)
    currentUserId.catch(() => (currentUserId = null))
    return currentUserId
  }

  /**
   * Display names of the playlist owners seen so far. Spotify removed user
   * lookups for Development Mode apps, so these are the only names available
   * for whoever added a song to a shared playlist.
   */
  const ownerNames = new Map<string, string>()
  const rememberOwner = (raw: RawPlaylist) => {
    if (raw.owner.display_name) ownerNames.set(raw.owner.id, raw.owner.display_name)
  }

  /**
   * Adds `uris` after the `addedBefore` tracks an earlier attempt already
   * saved. The playlist exists by now, so a failure says how far it got.
   */
  async function addInBatches(playlist: SavedPlaylist, uris: string[], addedBefore: number): Promise<SavedPlaylist> {
    let added = 0
    try {
      while (added < uris.length) {
        const batch = uris.slice(added, added + ADD_BATCH_SIZE)
        await client.request(itemsPath(playlist.id), { method: 'POST', body: { uris: batch } })
        added += batch.length
      }
    } catch (error) {
      const progress = addedBefore + added
      throw new PlaylistSaveError(error, { playlist: { ...playlist, trackCount: progress }, added: progress })
    }
    return { ...playlist, trackCount: addedBefore + uris.length }
  }

  const likedSongs = async (): Promise<Playlist> => {
    const page = await client.request<{ total: number }>('/me/tracks?limit=1')
    return likedSongsPlaylist(page.total)
  }

  return {
    async getPlaylists() {
      const [me, liked, raw] = await Promise.all([
        userId(),
        likedSongs(),
        client.getAll<RawPlaylist | null>(`/me/playlists?limit=${PAGE_SIZE}`),
      ])
      const valid = raw.filter((p): p is RawPlaylist => !!p)
      valid.forEach(rememberOwner)
      const playlists = valid.map((p) => mapPlaylist(p, me))
      return [liked, ...playlists.filter((p) => p.readable), ...playlists.filter((p) => !p.readable)]
    },

    async getPlaylist(playlistId) {
      if (playlistId === LIKED_SONGS_ID) return likedSongs()
      const [me, raw] = await Promise.all([
        userId(),
        client.request<RawPlaylist>(`/playlists/${encodeURIComponent(playlistId)}`),
      ])
      rememberOwner(raw)
      return mapPlaylist(raw, me)
    },

    async getPlaylistTracks(playlistId, onProgress) {
      // `market=from_token` makes Spotify mark tracks unavailable in the user's country.
      const path =
        playlistId === LIKED_SONGS_ID
          ? `/me/tracks?limit=${PAGE_SIZE}&market=from_token`
          : `/playlists/${encodeURIComponent(playlistId)}/items?limit=${PAGE_SIZE}&market=from_token`
      const [me, entries] = await Promise.all([userId(), client.getAll<RawEntry>(path, onProgress)])
      return toPlayableTracks(entries, me, (id) => ownerNames.get(id))
    },

    async createPlaylist(name, trackUris, resume) {
      let playlist = resume?.playlist
      if (!playlist) {
        const created = await client.request<RawPlaylist>('/me/playlists', {
          method: 'POST',
          body: { name, public: false, description: 'Made with Swipeify' },
        })
        playlist = {
          id: created.id,
          name: created.name,
          trackCount: 0,
          alreadyThere: 0,
          url: created.external_urls?.spotify ?? `https://open.spotify.com/playlist/${created.id}`,
        }
      }
      const addedBefore = resume?.added ?? 0
      return addInBatches(playlist, trackUris.slice(addedBefore), addedBefore)
    },

    async addToPlaylist(target, trackUris, resume) {
      if (!canAddTo(target)) throw new Error('Swipeify can only add songs to playlists you own or collaborate on.')
      // Read what is in the playlist right now so nothing ends up in it twice. This also
      // makes a retry safe: tracks an earlier attempt added are simply skipped this time.
      const entries = await client.getAll<RawEntry>(`${itemsPath(target.id)}?limit=${PAGE_SIZE}`)
      const present = new Set(entries.map((entry) => (entry.item ?? entry.track)?.uri))
      const wanted = [...new Set(trackUris)]
      const missing = wanted.filter((uri) => !present.has(uri))
      // Tracks a failed attempt added are present now, but they belong to this save.
      const addedBefore = resume?.added ?? 0
      const playlist: SavedPlaylist = {
        id: target.id,
        name: target.name,
        trackCount: addedBefore,
        alreadyThere: Math.max(0, wanted.length - missing.length - addedBefore),
        url: target.externalUrl,
      }
      try {
        return await addInBatches(playlist, missing, addedBefore)
      } catch (error) {
        // Logins from before this feature lack `playlist-modify-public`, so public playlists refuse.
        if (error instanceof PlaylistSaveError && error.cause instanceof SpotifyApiError && error.cause.status === 403) {
          throw new PlaylistSaveError(
            new Error(
              'Spotify did not allow adding to this playlist. If you connected Swipeify before it could add to ' +
                'existing playlists, log out and connect again to grant that permission.',
            ),
            error.progress,
          )
        }
        throw error
      }
    },
  }
}
