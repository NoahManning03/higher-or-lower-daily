# Higher or Lower

**Devvit app name:** `sub-higher-lower`

Higher or Lower is a daily game for any Reddit community. On first install, moderators get one Mod Discussion in modmail that explains how to start. A moderator then creates one post, and everyone in the community plays the same ten guesses against that community's own top posts. There is no AI and no request to a server outside Reddit.

## How a round works

The daily set is 11 posts. The first is the starting card, shown with the score Reddit returned. Each of the next 10 is a guess: the player sees that post's title, and a thumbnail when Reddit provided one, and chooses Higher or Lower. The score is out of 10.

The set is chosen once per community per UTC date and stored, so later votes do not change the puzzle and two players cannot get different posts. A player gets one run. Leaving halfway saves the round they are on. Finishing updates a streak when they also finished yesterday (UTC). The recap opens from the feed card and lists the posts. The block they can copy does not include titles or the community's scores. It does include a link back to this community, so someone who receives the shared result can find the game. A practice result uses the same kind of link. After a finished round, a moderator of this community also sees the app install-page URL as copyable text in the expanded view. Other players do not.

If the community does not have 11 eligible posts with different scores in the month, the year, or all time, the post offers a practice round instead of a dead end. The practice round uses 11 made-up sample posts and scores bundled with the app. It is labeled as practice, it is not built from Reddit posts, and it can be replayed. Practice results do not change streaks, the leaderboard, stored daily results, or the locked daily puzzle. The post still says why the real daily puzzle is unavailable and what it needs. As soon as the community qualifies, the real puzzle is used.

A post whose date never received a real daily puzzle stays a practice round after 00:00 UTC, including a demo post opened days later. That older practice post does not talk about today's puzzle and does not show a countdown. A post that did receive a real puzzle still closes after its UTC day, even if the player never finished it. A missing or expired stored puzzle, or a failed read, does not turn that post into practice.

When a player opens a closed older daily post, the app looks up today's saved post in this community. The server checks that the saved post is still live, belongs to this community, was made by this app, uses this app's daily title, and stores today's puzzle date. The link is built from that post's own permalink. If that check passes, the closed post shows **Open today's post** and the existing Reddit URL. If today's post is missing, fails the check, or the lookup takes more than a second, the closed post tells the player to check the community. The app does not create a post from this screen, and it does not show today's titles or scores. If the first load is slow, the post keeps saying **Loading the puzzle…** and retries once, within about 20 seconds, before showing an error.

## For moderators

Install the app on the community. The first install sends one welcome Mod Discussion in modmail, visible to moderators only, with the steps below. That message is sent once for the installation. An upgrade does not send it again. If modmail cannot be delivered, the install still finishes and the daily schedule is still set up.

Open the community menu and choose **Create today's Higher or Lower post**. That creates the custom post for the current UTC date. Running it again opens the post that is already up instead of making a second one.

The game works if you change nothing. Auto-post is off, the lookback is the past month, the minimum score is 1, the minimum score gap is 0, no flairs are excluded, and the post is not pinned.

| Setting | Default | What it does |
| --- | --- | --- |
| Post a daily Higher or Lower automatically | Off | When on, a scheduler creates the day's post at the chosen UTC hour. |
| Daily post hour (UTC) | 00:00 UTC | The hour the auto-post runs. The puzzle date still changes at midnight UTC, so a later hour leaves less time to play that post. |
| Pin the daily post | Off | Pins the new post in the first free sticky slot. If both slots are full, the post is still created. |
| Where the posts come from | Top of the past month | Month or year. The app keeps posts from the last 30 or 365 days. If that gives fewer than 11 posts with different scores, it widens automatically: month, then year, then all time, and stops at the first window that works. |
| Minimum score | 1 | Posts below this score are skipped. |
| Minimum score gap | 0 | Consecutive posts in the day’s sequence differ in score by at least this much. The default 0 keeps the usual selection. Ties are still skipped. If the community cannot fill a sequence that meets the gap, that day falls back to the usual selection, so a real puzzle is kept when one can be built without the gap. If even that selection is short, the post offers the practice round. |
| Flairs to skip | Empty | Comma-separated flair text. Exact match, ignoring case. |

A puzzle that is already saved for today is kept, so a settings change does not swap the posts out from under people who have started. The new settings apply the next time a puzzle is built. A community that was short on posts is checked again after about 10 minutes, or immediately if the lookback, minimum score, minimum score gap, or flair list changed. Until then, players can use the practice round.

Auto-post stays off until you turn it on. Turning it on or changing the hour replaces the previous daily schedule. Install and upgrade do the same check, so an old schedule is not left behind. The welcome Mod Discussion is part of install only.

## Permissions

| Permission | Why |
| --- | --- |
| Reddit API, as the app account | Read the community's top posts, create the daily post, pin it when a moderator asks, and send one mods-only welcome in Mod Discussions on first install. The app account is a moderator of the community because installing the app adds it. `scope` is `user` because Devvit treats the old `moderator` scope as `user`. Posts are still submitted as the app, not as the moderator who clicked the menu. |
| Redis | The daily set, each player's score and streak, today's leaderboard, a separate practice-round score, the id of today's post, and a flag that the install welcome was sent. |
| HTTP fetch | Off. The app does not contact any host outside Reddit. |
| Media uploads, payments, realtime | Off. Thumbnails are Reddit image URLs already on the post. The app does not upload media. |

## Data handling

The daily set stores post ids, titles, scores, permalinks, and thumbnail URLs for that UTC date. Those are public post fields. It does not store author names. A player's Redis record is keyed by their user id and stores the score, each guess outcome, and the time they finished. The streak record stores the current streak, the best streak, and the last UTC date they finished. The leaderboard is those scores again, keyed by user id, so the post can show the top five without scanning every key. Display names are read when the recap is rendered and are not written to Redis.

Old daily keys expire after 30 days. A streak key is kept for 30 days after the last finish. Missing a day already resets the streak, so an expired streak key starts the next finish at 1.

See [PRIVACY.md](PRIVACY.md) and [TERMS.md](TERMS.md).

## What the game uses

Selection, scoring, and streaks are pure functions in `src/game/`, covered by unit tests. The same subreddit name and UTC date always produce the same set from the same candidate list. The list is sorted by post id before the shuffle, so the order Reddit returned does not matter.

| Piece | Source |
| --- | --- |
| Candidates | `reddit.getTopPosts({ timeframe: 'month' or 'year', limit: 200, pageSize: 100 })` |
| Score | `Post.score` |
| NSFW, removed, spam, quarantined | `Post.nsfw`, `Post.removed`, `Post.spam`, `Post.quarantined` |
| Flair | `Post.flair.text` |
| Thumbnail | `Post.thumbnail.url`, and only for a Reddit media host |
| Age | `Post.createdAt`, then a rolling 30- or 365-day cutoff |
| Player | `context.userId` |
| Names on the leaderboard | `reddit.getUserById`, at read time |

## SDK limits

These are the limits hit while building against Devvit 0.15.7. They are why the game is shaped the way it is.

1. **Top list, not a full archive.** `getTopPosts` returns Reddit's ranked top slice for `hour`, `day`, `week`, `month`, `year`, or `all`. There is no parameter for "every post in the last 30 days" or a custom timestamp range. This app requests at most 200 posts (`limit: 200`, `pageSize: 100`). Anything outside that slice cannot appear.

2. **The timeframe bucket and the rolling window are not the same thing.** (When the configured window is short, auto-widen repeats the read with `year`, then `all`, and the `all` pass has no age cutoff. The same seeded selection runs at each step.) The API's `month` and `year` are Reddit's buckets. After the listing returns, the selector drops posts older than 30 or 365 days and posts dated in the future. A post inside the rolling window that is not in the top 200 is still missing. A post Reddit includes in "month" but that is older than 30 days is dropped.

3. **Score is net score.** `Post.score` is documented as upvotes minus downvotes, or `0` when the score is unavailable. The Post model has no separate upvote count, downvote count, or `ups` field. The game compares `score` and shows that number. The default minimum of 1 skips a `0`, because a missing score and a true zero look the same.

4. **Ties are not a guess.** Two posts with the same score are not both kept. If that leaves fewer than 11 posts, the daily puzzle does not run and the post offers the practice round. An optional minimum score gap can also keep consecutive posts farther apart. A gap of 0 leaves selection unchanged. If the gap cannot be met, the usual selection is used for that day when it can still build a real puzzle.

5. **Thumbnails.** `Post.thumbnail` is `undefined` when Reddit sent a placeholder such as `self`, `default`, `nsfw`, or `spoiler`. The app does not call `getEnrichedThumbnail()`. That call is an extra request per post, it throws when there is no thumbnail, and for NSFW media it can return a blurred preview. HTTP fetch is disabled, so the server never downloads the image. The webview is given the URL only when the host is `i.redd.it`, `preview.redd.it`, `external-preview.redd.it`, or a `thumbs.redditmedia.com` host. If the client refuses the image, the title still shows. Spoiler posts stay in the game, but their image is not shown.

6. **Flair text.** Exclusion uses `Post.flair.text` only. A richtext flair with an empty `text` field cannot be matched. The setting is one comma-separated string, so a flair whose own text contains a comma cannot be listed. Match is exact, not a substring.

7. **Removed posts.** `Post.removed` is the flag the selector uses. Whether a removed post appears in the listing at all depends on the account making the call. Menu actions and the scheduler run as the app account, which is a moderator, so removals can be flagged and skipped. The deprecated `permissions.reddit.scope` value `"moderator"` is treated as `"user"` by the config schema. This app sets `"user"` and does not set `asUser`, so `submitCustomPost` still runs as the app account.

8. **NSFW.** Posts with `Post.nsfw` are skipped, along with spam and quarantined posts. A community whose top posts are all marked NSFW will get the practice round and the "not enough posts" explanation. That is intentional.

9. **Sticky slots.** `post.sticky()` with no position uses the bottom-most free slot. Slots 1 and 2 are the community pins. Slots 3 and 4 are profile pins. If both community slots are full, sticky throws and the post remains.

10. **Inline height.** `styles.height` must be from 72 to 512 pixels. The default entry uses 360 so the feed card stays under the tall maximum. That card does not scroll. Post titles start at a four-line clamp and drop lines if needed so the card stays inside 360px, and the recap, the posts-and-scores list, and the leaderboard open in the `expanded` entry. Reddit ignores the inline height when an entry is expanded. The expanded entry uses the tall height and may scroll.

11. **Scheduler resolution.** The daily job is a five-field cron at minute 0 of the chosen UTC hour. Moderators pick an hour, not a minute.

12. **One play is enforced in Redis, not by Reddit.** The platform does not offer a "this user already played today" primitive. The app stores the run under the user id and UTC date.

13. **Leaderboard names are not a stored profile.** Redis sorted sets can rank user ids by a numeric score. They cannot store a username beside that score without a second write. Names are resolved with `getUserById` for the top five when the recap is shown. A deleted or failed lookup is shown as "Player". The client is not given the user ids.

14. **Sorted-set tie break.** Equal point totals need a second key. The stored score is the points plus a value that prefers an earlier finish. The point total is recovered by dividing. This stays inside a normal Redis number. Devvit's `ZRANK` is ascending, so place 1 is computed from the size of the set.

15. **Post data is capped at 2KB.** `submitCustomPost` accepts `postData`, and the type documents a two-kilobyte limit. That is too small for 11 titles and thumbnail URLs, so the post stores only `{ puzzleDate }` and the puzzle lives in Redis. The title also ends with the UTC date, which is the fallback if post data is missing. A post stays on the date it was made. After midnight it shows that the puzzle has closed.

## Development

Use Node.js 24 or newer (`nvm use` reads `.nvmrc`).

```bash
npm install
npx devvit login
npm run type-check
npm test
npm run build
npx devvit playtest        # uses the dev subreddit in devvit.json
npm run preview            # local browser preview; Reddit and Redis are faked
```

`npm run preview` builds the post, then serves it at `http://127.0.0.1:4173/`. It uses the real game logic. Only Reddit and Redis are replaced, by in-memory fakes in `scripts/`. That preview is not part of the published app. The default scenario is a practice round. Switch scenarios with `POST /preview/scenario` and a JSON body whose `name` is `practice`, `practice-long-title`, `real`, `real-long-title`, `real-ties`, `logged-out`, `older-practice`, `older-real`, or `older-real-today`. `practice-long-title` and `real-long-title` use 300-character titles on both cards. `older-real` opens yesterday's real puzzle after one saved guess, so the post should stay closed. `older-real-today` does the same after saving a verified post for today, so the closed card can offer **Open today's post**.

`npm run type-check` checks the server with the default TypeScript config and the post with `tsconfig.client.json`. The client config sets the `browser` condition so `@devvit/web/client` resolves to the web-view build. `npm run test:layout` checks that the inline card still fits in 360px.

Upload a private version, then submit it for public App Directory review:

```bash
npx devvit upload
npx devvit publish --public
```

## Changes for review

The inline scroll trap from the v0.0.2 review is fixed. The default entry fits in the 360px inline height and no longer scrolls inside the post: `src/client/styles.css` sets `overflow: visible` on the inline card, and the only `overflow: auto` is on the expanded entry. The recap, the posts-and-scores list, and the leaderboard moved to expanded mode. On a finished game the card shows one line, such as "You scored 7/10 · Streak 3", and a **See recap & leaderboard** button. That button calls `requestExpandedMode` from the click handler and opens the `expanded` entry. Loading, playing (including the correct or not-quite banner), the practice round, and errors stay inside the inline height as well. The inline practice card shows a short label. The full "not enough posts" explanation opens in expanded mode.

## For reviewers

- App name: `sub-higher-lower` (display name: Higher or Lower)
- Server entry: `src/index.ts`, built to `dist/server/index.cjs`
- Post web view: `src/client/`, built to `dist/client`. `index.html` is the inline `default` entry and `expanded.html` is the `expanded` entry. No remote fonts, scripts, or CSS
- **Inline and expanded.** The feed uses the `default` entry at 360px. It shows the title, **Score n/10**, one meta line, the two posts, the question "Does the next post have a higher or lower score?", and Higher and Lower while the game is in progress. It does not set `overflow: auto` or `overflow: scroll` on `html`, `body`, or `main`, and it does not use `touch-action: none` or `overscroll-behavior: none`. When the game is over, **See recap & leaderboard** calls `requestExpandedMode` for the `expanded` entry. While a game is in progress, **Leaderboard** opens that same entry. A practice round uses **Why no daily puzzle?** for the full moderator note. The expanded view may scroll. It shows the game when it is not finished, the recap and copy button, the posts-and-scores list, and the leaderboard. After a finished round, a moderator of this community also sees the install-page URL. Practice cards use small local drawings instead of Reddit thumbnails.
- Config: `devvit.json`
- **Needs real posts for the daily puzzle.** The daily game needs a community with at least 11 SFW posts that have different scores. A brand-new or empty test subreddit offers a labeled practice round with made-up sample posts. The inline card says it is practice. **Why no daily puzzle?** opens the full explanation ("0 posts qualified, and the game needs 11 with different scores…") in expanded mode. Practice does not write the daily puzzle, daily scores, streaks, or the leaderboard. When the community later qualifies, the real puzzle is used.
- **Gameplay tests.** `src/runtime/gameplay.e2e.test.ts` drives the same functions `/api/state` and `/api/guess` call (`currentView`, `guessView`) against an in-memory Redis and a fake Reddit client with 15 posts. It checks a full 10-guess run and its score, that the unrevealed score is not sent early, that a second play the same day is refused, that the streak grows across consecutive dates and resets after a gap, that the leaderboard ranks by points then earlier finish, that logged-out viewers cannot save guesses, and auto-widen (month to year to all time, a practice round when all time is short, and identical picks for the same date). Practice tests check that a short community can finish and replay the sample round without writing daily keys, that a later qualifying listing switches to the real puzzle, and that an older practice-only post stays playable while an older real post stays closed even if its stored puzzle is gone or a read fails. A closed older real post links to today's verified post in the same community when that post exists, and otherwise tells the player to check the community. The closed view does not include today's titles or scores. The same file also checks the optional minimum score gap: default 0 leaves the saved set unchanged, a gap is kept when the posts allow it, an unmet gap falls back to a real puzzle, and a puzzle already saved for the UTC date stays put. Pure tests for selection, scoring, streaks, boards, settings, practice samples, and what the inline card hides are in `src/game/*.test.ts`.
- No HTTP allow-list, no external requests, no payments, no AI or language model
- Redis: `puzzle:{date}` (the daily set), `puzzle:{date}:kind` (whether that date stored a real set or only practice; kept so an older post is not mistaken for practice after the daily set expires), `play:{date}:{userId}` (that player's score), `practice:{date}:{userId}` (that player's practice round, kept apart from the daily score), `streak:{userId}`, `board:{date}` (the same scores, for the top five), `post:{date}` (the post id), `welcome:sent` (set after the install Mod Discussion is delivered). Daily keys expire after 30 days. The kind marker and the welcome flag stay for the life of the install. Locks and a 10-minute "not enough posts" marker are the only other keys
- The app does not remove, approve, ban, vote, or comment. On first install it sends one Mod Discussion to moderators. It does not create or pin a post from the install trigger
- The copy block is the player's score grid plus a link to the current community (`https://www.reddit.com/r/<name>/`). Real and practice results both include that link. The app does not post the result or call a share API. **Copy result** reports whether the copy succeeded or failed.
- After a finished round, expanded mode shows `https://developers.reddit.com/apps/sub-higher-lower` only when the signed-in user moderates the current subreddit. The server checks that with `reddit.getModerators({ subredditName, username })`. Inline views skip that check. A failed or timed-out check hides the link and still returns the recap. **Open install page** calls `navigateTo` from `@devvit/web/client`. The URL stays on screen as copyable text if that navigation is unavailable. The inline feed card does not show this.
