import { describe, expect, it, vi } from 'vitest'
import { LIKED_SONGS_ID } from '../../types/music'
import { PlaylistSaveError } from '../musicService'
import { createSpotifyClient } from './client'
import { mapPlaylist } from './mapping'
import { createSpotifyMusicService } from './spotifyMusicService'
import { json, scriptedFetch } from './testUtils'

function setup(...responses: Response[]) {
  const http = scriptedFetch(...responses)
  const auth = { getAccessToken: vi.fn(async () => 't'), forceRefresh: vi.fn(async () => 't') }
  const service = createSpotifyMusicService(createSpotifyClient({ auth, fetch: http.fetch }))
  return { service, http }
}

const playlist = (id: string, ownerId: string) => ({
  id,
  uri: `spotify:playlist:${id}`,
  name: id,
  images: [],
  owner: { id: ownerId, display_name: ownerId },
  items: { total: 3 },
})

const track = (id: string) => ({ type: 'track', id, uri: `spotify:track:${id}`, name: id, duration_ms: 1000 })

/** One page of playlist items holding exactly these URIs. */
const page = (uris: string[]) =>
  json(200, { items: uris.map((uri) => ({ item: { ...track(uri), uri } })), total: uris.length, next: null })

describe('spotify music service', () => {
  it('lists Liked Songs first, then readable playlists, then followed ones', async () => {
    // Promise.all fires /me, /me/tracks and /me/playlists in that order.
    const { service } = setup(
      json(200, { id: 'me' }),
      json(200, { items: [], total: 1234, next: null }),
      json(200, {
        items: [playlist('followed', 'qmusic'), null, playlist('mine', 'me')],
        total: 3,
        next: null,
      }),
    )
    const playlists = await service.getPlaylists()
    expect(playlists.map((p) => [p.id, p.readable])).toEqual([
      [LIKED_SONGS_ID, true],
      ['mine', true],
      ['followed', false],
    ])
    expect(playlists[0].trackCount).toBe(1234)
  })

  it('loads every page of a playlist from the new /items endpoint, filtered and deduped', async () => {
    const { service, http } = setup(
      json(200, { id: 'me' }),
      json(200, {
        items: [{ item: track('a') }, { item: { ...track('ep'), type: 'episode' } }],
        total: 4,
        next: 'https://api.spotify.com/v1/next-page',
      }),
      json(200, { items: [{ item: track('b') }, { item: track('a') }], total: 4, next: null }),
    )
    const onProgress = vi.fn()
    const tracks = await service.getPlaylistTracks('p1', onProgress)
    expect(tracks.map((t) => t.id)).toEqual(['a', 'b'])
    expect(http.call(1).url).toBe('https://api.spotify.com/v1/playlists/p1/items?limit=50&market=from_token')
    expect(onProgress).toHaveBeenLastCalledWith(4, 4)
  })

  it('reads Liked Songs from the saved-tracks endpoint', async () => {
    const { service, http } = setup(
      json(200, { id: 'me' }),
      json(200, { items: [{ track: track('a') }], total: 1, next: null }),
    )
    expect((await service.getPlaylistTracks(LIKED_SONGS_ID)).map((t) => t.id)).toEqual(['a'])
    expect(http.call(1).url).toBe('https://api.spotify.com/v1/me/tracks?limit=50&market=from_token')
  })

  it('says who added each song, naming others after a playlist owner where possible', async () => {
    const { service } = setup(
      // getPlaylist: /me and the playlist (owned by Sam), then the items.
      json(200, { id: 'me' }),
      json(200, { ...playlist('shared', 'sam'), owner: { id: 'sam', display_name: 'Sam' }, collaborative: true }),
      json(200, {
        items: [
          { item: track('mine'), added_by: { id: 'me' } },
          { item: track('sams'), added_by: { id: 'sam' } },
          { item: track('alexs'), added_by: { id: 'alex' } },
          { item: track('named'), added_by: { id: 'kim', display_name: 'Kim' } },
        ],
        total: 4,
        next: null,
      }),
    )
    await service.getPlaylist('shared')
    const tracks = await service.getPlaylistTracks('shared')
    expect(tracks.map((t) => t.addedBy)).toEqual([
      { id: 'me', name: null, isYou: true },
      { id: 'sam', name: 'Sam', isYou: false },
      { id: 'alex', name: null, isYou: false },
      { id: 'kim', name: 'Kim', isYou: false },
    ])
  })

  it('creates a private playlist and adds tracks in batches of 100', async () => {
    const uris = Array.from({ length: 205 }, (_, i) => `spotify:track:${i}`)
    const { service, http } = setup(
      json(201, { id: 'new', name: 'Fresh', external_urls: { spotify: 'https://open.spotify.com/playlist/new' } }),
      json(201, { snapshot_id: '1' }),
      json(201, { snapshot_id: '2' }),
      json(201, { snapshot_id: '3' }),
    )
    const created = await service.createPlaylist('Fresh', uris)

    expect(created).toEqual({
      id: 'new',
      name: 'Fresh',
      trackCount: 205,
      alreadyThere: 0,
      url: 'https://open.spotify.com/playlist/new',
    })
    expect(http.call(0)).toMatchObject({ url: 'https://api.spotify.com/v1/me/playlists', method: 'POST' })
    expect(JSON.parse(String(http.call(0).body))).toMatchObject({ name: 'Fresh', public: false })
    const batches = [1, 2, 3].map((i) => JSON.parse(String(http.call(i).body)).uris.length)
    expect(batches).toEqual([100, 100, 5])
    expect(http.call(1).url).toBe('https://api.spotify.com/v1/playlists/new/items')
  })

  it('reports how far it got when adding tracks fails, and resumes without a new playlist', async () => {
    const uris = Array.from({ length: 205 }, (_, i) => `spotify:track:${i}`)
    const { service, http } = setup(
      json(201, { id: 'new', name: 'Fresh', external_urls: { spotify: 'https://open.spotify.com/playlist/new' } }),
      json(201, { snapshot_id: '1' }),
      json(500, { error: { message: 'boom' } }),
      // The retry: only the missing batches, no second POST /me/playlists.
      json(201, { snapshot_id: '2' }),
      json(201, { snapshot_id: '3' }),
    )

    const error = await service.createPlaylist('Fresh', uris).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PlaylistSaveError)
    const { progress } = error as PlaylistSaveError
    expect(progress).toMatchObject({ added: 100, playlist: { id: 'new', trackCount: 100 } })

    const created = await service.createPlaylist('Fresh', uris, progress)
    expect(created).toMatchObject({ id: 'new', trackCount: 205 })
    expect(http.mock).toHaveBeenCalledTimes(5)
    expect(http.call(3).url).toBe('https://api.spotify.com/v1/playlists/new/items')
    const retried = [3, 4].map((i) => JSON.parse(String(http.call(i).body)).uris)
    expect(retried[0][0]).toBe('spotify:track:100')
    expect(retried.map((b) => b.length)).toEqual([100, 5])
  })

  describe('adding to an existing playlist', () => {
    const target = mapPlaylist(
      { ...playlist('mine', 'me'), external_urls: { spotify: 'https://open.spotify.com/playlist/mine' } },
      'me',
    )
    it('adds only the tracks the playlist does not have yet', async () => {
      const { service, http } = setup(page(['spotify:track:a', 'spotify:track:b']), json(201, { snapshot_id: '1' }))

      const saved = await service.addToPlaylist(target, [
        'spotify:track:a',
        'spotify:track:c',
        'spotify:track:b',
        'spotify:track:d',
      ])

      expect(saved).toEqual({
        id: 'mine',
        name: 'mine',
        trackCount: 2,
        alreadyThere: 2,
        url: 'https://open.spotify.com/playlist/mine',
      })
      expect(http.call(0).url).toBe('https://api.spotify.com/v1/playlists/mine/items?limit=50')
      expect(http.call(1)).toMatchObject({ url: 'https://api.spotify.com/v1/playlists/mine/items', method: 'POST' })
      expect(JSON.parse(String(http.call(1).body)).uris).toEqual(['spotify:track:c', 'spotify:track:d'])
    })

    it('makes no add request when every track is already there', async () => {
      const { service, http } = setup(page(['spotify:track:a']))
      const saved = await service.addToPlaylist(target, ['spotify:track:a'])
      expect(saved).toMatchObject({ trackCount: 0, alreadyThere: 1 })
      expect(http.mock).toHaveBeenCalledTimes(1)
    })

    it('resumes after a failure by adding only what is still missing', async () => {
      const uris = Array.from({ length: 150 }, (_, i) => `spotify:track:${i}`)
      const { service, http } = setup(
        page(['spotify:track:0']),
        json(201, { snapshot_id: '1' }),
        json(500, { error: { message: 'boom' } }),
        // The retry re-reads the playlist, which now also holds the first batch.
        page(uris.slice(0, 101)),
        json(201, { snapshot_id: '2' }),
      )

      const error = await service.addToPlaylist(target, uris).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(PlaylistSaveError)
      const { progress } = error as PlaylistSaveError
      expect(progress).toMatchObject({ added: 100, playlist: { id: 'mine', trackCount: 100, alreadyThere: 1 } })

      const saved = await service.addToPlaylist(target, uris, progress)
      expect(saved).toMatchObject({ trackCount: 149, alreadyThere: 1 })
      expect(JSON.parse(String(http.call(4).body)).uris).toEqual(uris.slice(101))
    })

    it('explains a refusal, which logins without the public-playlist permission get', async () => {
      const { service } = setup(page([]), json(403, { error: { message: 'Insufficient client scope' } }))
      const error = await service.addToPlaylist(target, ['spotify:track:a']).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(PlaylistSaveError)
      expect((error as Error).message).toMatch(/log out and connect again/)
      expect((error as PlaylistSaveError).progress.added).toBe(0)
    })

    it('refuses playlists the user cannot change', async () => {
      const { service, http } = setup()
      const followed = mapPlaylist(playlist('theirs', 'someone'), 'me')
      await expect(service.addToPlaylist(followed, ['spotify:track:a'])).rejects.toThrow(/own or collaborate/)
      expect(http.mock).not.toHaveBeenCalled()
    })
  })
})
