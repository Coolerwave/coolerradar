CoolerRadar by Cooler.

![Built with Grok](https://img.shields.io/badge/built%20with-Grok-black)

Built with Grok.

A free browser extension for people applying to X's Original Content Rewards. Before you apply, it checks your recent posts and shows which ones X might not count as original, so you can rewrite or remove them first.

**Text only for now.** Videos, images and other creatives are not checked yet.

It runs in the browser you already use for x.com. No CoolerRadar account, no server, no analytics, and no calls to private x.com APIs: it uses the normal x.com search page, the same way you would by hand.

## What it does

- **Profile check.** Open your own profile and run a Quick check (10 newest posts) or a Full check (25). Replies, reposts and very short posts are skipped.
- **Draft check.** A small radar button next to the Post button checks a draft before you publish. It never blocks posting.
- **Results, per post:**
  - ✅ **Original**: no similar posts found.
  - ⚠️ **Earlier match**: the same text was posted before yours. X may not count this post as original. Delete it or rewrite it in your own words before you apply.
  - 📰 **Same story posted earlier**: an earlier post tells the same story in different words (shared names, numbers and details). It may just be the same public news. If you retold that post, add your own angle and source, or remove it.
  - 🚨 **Copied from you**: someone posted your text after you. Yours came first. Keep both links in case you need to appeal.
  - 📰 **Same story posted later**: a later post retells yours in different words.
- **Copy evidence** copies both links and timestamps. **Reply with original link** opens a prefilled reply that you send yourself. Nothing is posted automatically, and there is no report button.
- **Export PNG**: a shareable card with your profile's originality score.

CoolerRadar checks your own profile only.

## Why X can reject an application

X lists these requirements for [Original Content Rewards](https://help.x.com/en/using-x/original-content-rewards):

- X Premium subscription
- 500 verified followers
- 500K home timeline impressions from verified users in the last 90 days (replies don't count)
- Original content: copied or reuploaded posts are not eligible

CoolerRadar checks only the last point, and only for text. It can't see your followers or impressions, and a clean result doesn't guarantee approval.

## Install (Chrome, Edge, Brave, Arc, Opera)

1. Download this repository as a ZIP (Code → Download ZIP) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Open [x.com](https://x.com), log in, and reload the tab if it was already open.
5. Go to your profile and click **Quick check**, or use the toolbar icon.

Firefox and the Chrome Web Store version are coming later.

## How matching works

1. Cleanup removes links, @mentions, hashtags, emoji and extra spaces, then lowercases the text.
2. For each post, up to three searches run on x.com (Latest): the most distinctive exact phrase of 6–10 words, plus up to two keyword searches built from names, numbers and rare words, such as `solazola (pornhub OR tiktok OR eva)`. Keyword searches find retellings where every sentence was reworded.
3. Each result is compared with your post. 70% or more similar wording (word pairs, Jaccard) is an exact match. A result cut off at "Show more" still counts if it starts the same way and almost all of it matches.
4. Below that, a result counts as the **same story** when it shares enough names, numbers and content words with your post, ignoring word order. A post that only mentions the same person does not count.
5. Text inside a post you quoted is kept apart, so the post you quoted never shows up as a match.
6. Post time comes from the post id: `timestamp_ms = (id >> 22) + 1288834974657`, using `BigInt`. The earlier post counts as first.

There is a random 3–6 second wait between searches. Results are saved in `chrome.storage.local` on your computer, and the next check shows `+N new matches since last check`.

Profile originality is the share of checked posts that are not an earlier match, not the same story as an earlier post, and not a repeat of your own older post.

## Limitations

- Text only. Videos, images and other creatives are not checked yet.
- Retellings are found only when they keep names, numbers or distinctive words. Translations are not detected.
- x.com search doesn't find everything, especially older posts, and one results page is read per search.
- Too many checks can hit x.com rate limits. CoolerRadar waits between searches and pauses if x.com asks it to slow down.
- This is not an official x.com tool.

## Disclaimer

Heuristic tool. A match is not proof of copying. Not affiliated with X Corp. Provided as is, without warranty.

## Roadmap

- Video check by link: compare a suspicious post's video with yours, frame by frame
- "My accounts" setting, so your other accounts don't show up as matches
- Translation detection
- Text in images (OCR)
- Chrome Web Store and Firefox releases

## License

MIT. See [LICENSE](LICENSE).
