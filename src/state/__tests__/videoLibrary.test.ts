import { describe, expect, it } from 'vitest';
import { applyCacheLimit, MAX_CACHED_VIDEOS, type StoredVideoMeta } from '../videoLibraryStore';

function makeVideo(id: string, createdAt: number, bookmarked = false): StoredVideoMeta {
  return {
    id,
    activityId: `act-${id}`,
    activityName: `Run ${id}`,
    fileName: `run-${id}.mp4`,
    width: 1080,
    height: 1920,
    durationSec: 15,
    bytes: 1_500_000,
    createdAt,
    bookmarked,
  };
}

describe('Video Library Cache & Bookmark Retention', () => {
  it('caps unbookmarked cached videos at MAX_CACHED_VIDEOS (4) and evicts oldest', () => {
    const list = [
      makeVideo('1', 100),
      makeVideo('2', 200),
      makeVideo('3', 300),
      makeVideo('4', 400),
      makeVideo('5', 500),
      makeVideo('6', 600),
    ];

    const { kept, evictedIds } = applyCacheLimit(list, MAX_CACHED_VIDEOS);
    expect(kept.map(v => v.id)).toEqual(['6', '5', '4', '3']);
    expect(evictedIds).toEqual(['2', '1']);
  });

  it('never evicts bookmarked videos regardless of cache limit', () => {
    const list = [
      makeVideo('b1', 50, true),
      makeVideo('b2', 60, true),
      makeVideo('c1', 100, false),
      makeVideo('c2', 200, false),
      makeVideo('c3', 300, false),
      makeVideo('c4', 400, false),
      makeVideo('c5', 500, false),
    ];

    const { kept, evictedIds } = applyCacheLimit(list, MAX_CACHED_VIDEOS);
    expect(kept.filter(v => v.bookmarked).map(v => v.id)).toEqual(['b2', 'b1']);
    expect(kept.filter(v => !v.bookmarked).map(v => v.id)).toEqual(['c5', 'c4', 'c3', 'c2']);
    expect(evictedIds).toEqual(['c1']);
  });
});
