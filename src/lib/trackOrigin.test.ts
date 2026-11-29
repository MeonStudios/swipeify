import { describe, expect, it } from 'vitest'
import type { Track } from '../types/music'
import { hasOtherContributors, trackOrigin } from './trackOrigin'

const base: Track = {
  id: 't',
  uri: 'spotify:track:t',
  name: 'T',
  artists: [],
  album: { id: 'al', name: 'Album', images: [] },
  durationMs: 1000,
  externalUrl: 'https://open.spotify.com/track/t',
}

const chill = { id: 'p1', name: 'Chill' }
const gym = { id: 'p2', name: 'Gym' }
const road = { id: 'p3', name: 'Road trip' }

const you = { id: 'me', name: null, isYou: true }
const sam = { id: 's', name: 'Sam', isYou: false }

describe('trackOrigin', () => {
  it('says nothing for a single playlist only you add to', () => {
    expect(trackOrigin({ ...base, sourcePlaylistIds: ['p1'] }, [chill], false)).toBeNull()
    expect(trackOrigin({ ...base, sourcePlaylistIds: ['p1'], addedBy: you }, [chill], false)).toBeNull()
  })

  it('names the source playlists in a merged session', () => {
    expect(trackOrigin({ ...base, sourcePlaylistIds: ['p2'] }, [chill, gym], false)).toBe('From Gym')
    expect(trackOrigin({ ...base, sourcePlaylistIds: ['p1', 'p2'] }, [chill, gym], false)).toBe('From Chill + Gym')
    expect(trackOrigin({ ...base, sourcePlaylistIds: ['p1', 'p2', 'p3'] }, [chill, gym, road], false)).toBe(
      'From Chill + 2 more',
    )
  })

  it('says who added the song', () => {
    expect(trackOrigin({ ...base, addedBy: sam }, [chill], true)).toBe('Added by Sam')
    expect(trackOrigin({ ...base, addedBy: { id: 'x', name: null, isYou: false } }, [chill], true)).toBe(
      'Added by a collaborator',
    )
    expect(trackOrigin({ ...base, sourcePlaylistIds: ['p1'], addedBy: sam }, [chill, gym], true)).toBe(
      'From Chill · added by Sam',
    )
  })

  it('says "added by you" when others added songs too', () => {
    expect(trackOrigin({ ...base, addedBy: you }, [chill], true)).toBe('Added by you')
    expect(trackOrigin({ ...base, sourcePlaylistIds: ['p2'], addedBy: you }, [chill, gym], true)).toBe(
      'From Gym · added by you',
    )
  })

  it('treats songs saved before "you" was tracked as added by someone else', () => {
    expect(hasOtherContributors([{ ...base, addedBy: you }])).toBe(false)
    expect(hasOtherContributors([{ ...base, addedBy: you }, { ...base, addedBy: { id: 's', name: 'Sam' } }])).toBe(true)
  })
})
