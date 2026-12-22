# Privacy policy

Higher or Lower is a daily game that runs inside Reddit. It builds a puzzle from a community's public posts and saves a score for the person who played. This policy describes what the app does with that information.

## Who can use it

Anyone who can open the daily post can play, once they are logged in. Logged-out viewers see a prompt to log in. Moderators of a community where the app is installed can create the daily post, turn on the automatic post, and change the lookback, minimum score, flair list, hour, and pin setting.

## What the app reads

To build a puzzle, the app reads public fields of posts in that community's top list:

- title, score, permalink, and creation time
- whether the post is marked NSFW, removed, spam, quarantined, or spoiler
- flair text, when Reddit provides it
- the author name, only to skip deleted accounts and the app's own account
- a thumbnail URL, when Reddit already attached one

The author name is not stored. The thumbnail is not downloaded. The app does not read post bodies, comments, votes other than the score field, modmail, or the mod log. On the first install it sends one Mod Discussion to the community's moderators explaining how to start. It does not read replies, and it does not send that message again on upgrade.

When someone plays, the app reads their Reddit user id from the request so it can save that person's score and streak. It does not read their email, age, or karma.

To label the top five on the leaderboard, the app reads the current username for those user ids at the moment the recap is shown. It does not write those names down.

## What the app stores

Reddit-hosted Redis for that installation holds:

- the daily set: post id, title, score, permalink, and thumbnail URL for the 11 posts
- a marker for each UTC date saying whether that date stored a real puzzle or only a practice round
- a player's score for a date, keyed by user id: how many they got right, each guess outcome, and whether they finished
- a player's practice-round progress for a date, keyed separately by user id, used only when the community cannot build a daily puzzle
- a streak, keyed by user id: the current count, the best count, and the last UTC date they finished
- today's leaderboard: the same scores, keyed by user id, so the post can show the top five
- the id and Reddit URL of the daily post, so the menu does not create a second one
- a flag that the install welcome was sent, so a later install trigger does not send it again

Thresholds, the hour, and the flair list are install settings kept by Reddit for that community. They are not copied into Redis.

The app does not store usernames, email addresses, or a history of someone browsing the post without playing.

## What leaves Reddit

Nothing. The app does not use HTTP fetch, external servers, analytics, advertising, or a language model. Scores are shown in the Reddit post to the person playing. The copy block is produced on their device. The app does not post that block, send it in a message, or call a share API.

Thumbnail images, when shown, are loaded by the Reddit client from Reddit's own image hosts. The app server does not request those images.

## How long data lasts

The daily set, the day's scores, practice-round progress, the leaderboard, and the saved post id expire 30 days after they are written. A streak expires 30 days after the last finish. A short "not enough posts" note expires after about 10 minutes so the app can try again. The date marker that distinguishes a real puzzle from a practice-only post, and the welcome flag, stay until the app is uninstalled.

Uninstalling the app removes it from the community. Moderators can uninstall it at any time from the community's app settings. Reddit may keep the install settings and the posts the app already created under Reddit's own retention. Uninstalling does not delete those posts.

## Contact

Questions about this app can be sent to the app developer through Reddit. This app is not operated by Reddit, and this policy is not Reddit's privacy policy.
