/** In-memory Reddit and Redis for the local preview. Not used by the published app. */

const DAY_MS = 24 * 60 * 60 * 1000;

export const context = {
  subredditName: 'quietclub',
  userId: 't2_preview1',
  appName: 'sub-higher-lower',
  appSlug: 'sub-higher-lower',
  postId: undefined,
  postData: undefined,
};

export const settingValues = {};

export const settings = {
  async get(name) {
    return settingValues[name];
  },
};

function fakePost(id, score, title, ageDays = 2) {
  return {
    id: `t3_${id}`,
    title,
    score,
    permalink: `/r/quietclub/comments/${id}/post_${id}/`,
    createdAt: new Date(Date.now() - ageDays * DAY_MS),
    nsfw: false,
    removed: false,
    spam: false,
    quarantined: false,
    spoiler: false,
    authorName: 'neighbor',
    flair: undefined,
    thumbnail: undefined,
  };
}

/** Reddit's title limit, and the limit this app keeps after cleaning. */
export const TITLE_MAX = 300;

export function maxLengthTitle(seed) {
  const chunk = `${seed} title keeps going with more words so the inline card has to wrap across several lines `;
  let text = '';
  while (text.length < TITLE_MAX) text += chunk;
  return text.slice(0, TITLE_MAX);
}

export function qualifyingPosts(longTitle = false) {
  return Array.from({ length: 15 }, (_item, index) =>
    fakePost(
      `p${String(index).padStart(2, '0')}`,
      (index + 1) * 37,
      longTitle ? maxLengthTitle(`Community post ${index + 1}`) : `Community post ${index + 1}`,
    ),
  );
}

export function tiedPosts() {
  const posts = qualifyingPosts();
  posts.push(fakePost('tie', 37, 'A tied score that should not become a guess'));
  return posts;
}

let community = [];
let listingFails = false;
let postReadFails = false;
let todayPost = null;

export function setCommunity(posts) {
  community = posts;
}

export function setListingFails(value) {
  listingFails = value;
}

export function setPostReadFails(value) {
  postReadFails = value;
}

export function setTodayPost(post) {
  todayPost = post;
}

export const reddit = {
  getTopPosts() {
    return {
      async get() {
        if (listingFails) throw new Error('listing down');
        return community.slice();
      },
    };
  },
  async getPostById(id) {
    if (postReadFails) throw new Error('post read down');
    if (todayPost && id === todayPost.id) {
      return {
        id: todayPost.id,
        title: todayPost.title,
        subredditName: todayPost.subredditName,
        permalink: todayPost.permalink,
        authorName: 'sub-higher-lower',
        removed: false,
        spam: false,
        removedByCategory: undefined,
        async getPostData() {
          return { puzzleDate: todayPost.date };
        },
      };
    }
    return { title: 'Higher or Lower · 2026-12-21' };
  },
  async getUserById(id) {
    return id === 't2_preview1' ? { username: 'previewplayer' } : undefined;
  },
  async getCurrentUsername() {
    return context.userId === 't2_preview1' ? 'previewplayer' : undefined;
  },
  getModerators() {
    return {
      async get() {
        return [];
      },
    };
  },
};

class FakeRedis {
  kv = new Map();
  zsets = new Map();
  failReads = false;

  live(key) {
    const entry = this.kv.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.kv.delete(key);
      return undefined;
    }
    return entry;
  }

  async get(key) {
    if (this.failReads) throw new Error('redis down');
    return this.live(key)?.value;
  }

  async set(key, value, options) {
    if (options?.nx && this.live(key)) return '';
    this.kv.set(key, { value, expiresAt: options?.expiration ? options.expiration.getTime() : null });
    return 'OK';
  }

  async del(...keys) {
    for (const key of keys) this.kv.delete(key);
  }

  async expire() {}

  async zAdd(key, ...members) {
    const set = this.zsets.get(key) ?? new Map();
    this.zsets.set(key, set);
    for (const entry of members) set.set(entry.member, entry.score);
    return members.length;
  }

  async zScore(key, member) {
    return this.zsets.get(key)?.get(member);
  }

  sorted(key) {
    const set = this.zsets.get(key) ?? new Map();
    return [...set.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || a.member.localeCompare(b.member));
  }

  async zRange(key, start, stop, options) {
    const rows = this.sorted(key);
    if (options?.reverse) rows.reverse();
    return rows.slice(start, stop + 1);
  }

  async zRank(key, member) {
    const index = this.sorted(key).findIndex((row) => row.member === member);
    return index === -1 ? undefined : index;
  }

  async zCard(key) {
    return this.zsets.get(key)?.size ?? 0;
  }

  snapshot() {
    return {
      keys: [...this.kv.keys()].sort(),
      boards: [...this.zsets.keys()].sort(),
    };
  }

  reset() {
    this.kv.clear();
    this.zsets.clear();
    this.failReads = false;
  }
}

export const redis = new FakeRedis();
