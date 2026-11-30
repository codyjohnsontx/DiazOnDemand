# Mux monthly cost for one course and a school's worth of members

Research for https://github.com/codyjohnsontx/DiazOnDemand/issues/66 (part of #57). Every figure was read from a Mux-owned page on 2026-11-29; nothing is taken from a third-party write-up. Prices change, so each figure is quoted as the page stated it on that day. The arithmetic is reproduced by `docs/research/mux-launch-cost/scripts/estimate.py`.

## Summary

At the launch shape, Mux's metered usage rounds to nothing. The app's direct-upload path sets no `video_quality` and no `max_resolution_tier`, so an upload lands on the account's default quality level at the 1080p tier; for an account created after 2024-08-28 that default is `basic`, where encoding is free, storage is $0.0030 per minute per month and delivery is $0.0010 per minute after 100,000 free delivered minutes each month. One course (8 lessons of 8 minutes, 64 minutes stored) costs $0.00 to encode and $0.19 per month to store; three courses (192 minutes) cost $0.58 per month to store. Delivery for 50, 150 or 300 members watching every lesson once, or 1.5 times, stays inside the 100,000 free minutes in every case asked - the heaviest, 300 members watching all three courses 1.5 times, is 86,400 minutes - so it is billed at $0.00. Pay as you go also carries a $20 monthly usage credit, which swallows the storage line, so the expected invoice at every size in the ticket is $0.00 per month, with roughly $0.19 to $0.58 per month of usage showing against the credit. The free delivery allowance is the number to watch: with three courses it runs out at about 347 members watching everything 1.5 times, or 260 at 2 times, and above it delivery costs $1.00 per 1,000 minutes. Signed URLs are listed as included, on-demand auto-generated captions are stated to carry no additional charge, there is no minimum or platform fee, and the only line item with a floor is that basic-quality assets are charged a minimum of one month of storage.

## Sources

| URL | What it gave | Date read |
|---|---|---|
| https://www.mux.com/pricing | Headline 1080p rates ("1080p basic (default on demand)", "1080p plus (default live)"), "100,000 delivery minutes free every month", "$20 monthly usage credit on pay as you go", "Launch is $20/mo for $100 credit; Scale is $500/mo for $1,000", "No platform fee, no per-seat fee. No credit card to start.", included-features list ("Signed URLs, domain and referrer restriction", "On-demand auto-generated captions"), Mux Robots rates, "first-tier list rates - a ceiling; volume discounts only make it lower" | 2026-11-29 |
| https://www.mux.com/docs/pricing/overview | Full rate tables by resolution tier, quality level and volume tier for encoding, storage, delivery, static renditions, cold storage, add-ons; proration and the basic one-month minimum; delivered-not-watched rule; pixel-count tier boundaries; "The default video quality level for assets in new accounts is basic."; cold storage mechanics | 2026-11-29 |
| https://www.mux.com/docs/pricing.txt | Plain-text copy of the pricing docs; confirmed the same rates, free allowances, credits and plans, and that thumbnails and signed URLs carry no separate price line | 2026-11-29 |
| https://www.mux.com/docs/pricing/estimating-video-costs | Method: delivery billed on minutes delivered including preload; views do not matter, total minutes do; resolution billed as received by the viewer; cost-estimate worked examples | 2026-11-29 |
| https://www.mux.com/docs/changelog/payg-plan-improvements-may-2025 | Dated "May 1, 2025": PAYG accounts "now benefit from 100,000 minutes of free video delivery" and "$20 of usage credit every month" | 2026-11-29 |
| https://www.mux.com/blog/free-plan | Dated May 1, 2025: Free Plan is "completely free, no credit card needed", 100,000 free delivery minutes; "$20 of usage credits" each month after adding a card; "once you're spending $40 or more a month, you should also check out the Launch Pre-pay credits" | 2026-11-29 |
| https://www.mux.com/blog/price-drop | Dated July 17, 2025: average 20% price drop; basic encoding stays $0; basic storage aligned with plus; free delivery minutes "now work across all resolutions and all qualities"; "every self-service customer now has automatic cold storage enabled by default"; static renditions became a paid add-on | 2026-11-29 |
| https://www.mux.com/docs/changelog/encoding-tiers-rename-and-default-video-quality | Dated "Aug 28, 2024": "Default `video_quality` will be `plus` for existing customers", "Default `video_quality` will be `basic` for new customers", "Only admins can change the default `video_quality` in Settings." | 2026-11-29 |
| https://www.mux.com/docs/api-reference/video/direct-uploads/create-direct-upload | Fields and defaults for `POST /video/v1/uploads`: `max_resolution_tier` defaults to `1080p`; `video_quality` has no API default (account default applies); `playback_policies`; `generated_subtitles` lives in `new_asset_settings.inputs[].generated_subtitles`; `timeout` default 3600 s; `mp4_support` deprecated for `static_renditions` | 2026-11-29 |
| https://www.mux.com/docs/api-reference/video/assets/create-asset | "The default video quality for an account can be set in the Mux Dashboard."; `max_resolution_tier`: "If not set, this defaults to `1080p`."; "If no `playback_policies` are set, the asset will have no playback IDs and will therefore not be playable." | 2026-11-29 |
| https://www.mux.com/docs/guides/use-video-quality-levels | Quality level descriptions: "There is no charge for video encoding when using basic quality."; "The plus quality level incurs a cost per video minute of encoding."; "The premium quality level incurs a higher cost per video minute of encoding, storage, and delivery."; feature table gives basic a maximum streaming resolution of 2160p (4K) and no live streaming | 2026-11-29 |
| https://www.mux.com/docs/guides/add-autogenerated-captions-and-use-transcripts | "There is no additional charge for this feature."; included "as part of the standard encoding and storage charges for Mux Video assets"; requested through `generated_subtitles` in the first `inputs` entry of `new_asset_settings` for direct uploads, or by posting to an existing asset's audio track `generate-subtitles` endpoint; backfill charge note for contract customers | 2026-11-29 |
| https://www.mux.com/docs/guides/get-images-from-a-video | Thumbnail URL shape `https://image.mux.com/{PLAYBACK_ID}/thumbnail.{png|jpg|webp}`; "If your `playback_id` is `signed`, you will need to also sign requests made for images and animated GIFs."; "a default limit of 1 thumbnail and 1 GIF for every 10 seconds of duration per asset"; no price stated | 2026-11-29 |
| https://www.mux.com/docs/guides/secure-video-playback | Signed playback: RS256 JWT with `sub`, `aud`, `exp`, `kid`; audiences `v` video, `t` thumbnail, `g` GIF, `s` storyboard, `d` DRM; "You probably only need one signing key active at a time, but you can create multiple."; no price stated | 2026-11-29 |
| https://www.mux.com/blog/you-either-die-an-mvp-or-live-long-enough-to-build-content-moderation | Dated August 18, 2021: "Mux will dynamically generate and cache the thumbnail at no extra cost." (the only Mux-authored statement of thumbnail cost found) | 2026-11-29 |
| https://www.mux.com/blog/tricky-storyboards-and-trick-play | Dated November 11, 2020: storyboards "free for our Mux Video developer community" | 2026-11-29 |

Pages that no longer resolve: `https://www.mux.com/docs/guides/stream-videos-in-four-k` and `https://www.mux.com/docs/guides/manage-automatic-cold-storage` both answered 404 on 2026-11-29. The `docs.mux.com` host now 308-redirects to `www.mux.com/docs/...`; the table lists the final URLs.

## 1. Price per minute, and the tier this app lands on

### Which tier the direct-upload path lands on

`apps/api/src/mux/mux-direct-upload.service.ts` sends exactly three things to `POST /video/v1/uploads`: `cors_origin`, `new_asset_settings.playback_policies` (one entry, `signed` for a PAID lesson and `public` otherwise) and `new_asset_settings.passthrough` (the lesson id). The full request body is quoted in "What this app's code sets" below. It sets no `video_quality`, no `max_resolution_tier`, no `encoding_tier`, no `static_renditions` or `mp4_support`, no `generated_subtitles`, no `normalize_audio`, no `master_access`, no `timeout` and no `test`. The file's own comment says why: "`video_quality` and `timeout` are deliberately not set: the first is an account-level choice with billing consequences, and the account default applies to both."

What Mux does with those omissions, per its API reference read 2026-11-29:

- `max_resolution_tier`: "If not set, this defaults to `1080p`." So every asset this app creates is encoded, stored and delivered at the 1080p tier at most, whatever the camera recorded. A 4K master is capped at 1080p; a 720p master is billed in the "Up to 720p" tier because the pricing overview says "Resolution-based pricing tiers are determined by the number of pixels in the video", with the 1080p tier running from 921,601 to 2,073,600 pixels and up-to-720p covering 921,600 and below.
- `video_quality`: the API reference gives no default of its own, only "The default video quality for an account can be set in the Mux Dashboard." The pricing overview states "The default video quality level for assets in new accounts is basic." and the 2024-08-28 changelog states "Default `video_quality` will be `basic` for new customers" and "`plus` for existing customers". The pricing page labels the 1080p basic column "default on demand". So the app lands on whatever the account's Settings pane says, and for an account opened after 2024-08-28 that is `basic` unless an admin changed it. The estimate below uses `basic`; the `plus` difference is given as a sensitivity.
- `static_renditions`: not requested, so no MP4 preparation or MP4 storage charges apply.
- `generated_subtitles`: not requested, so no caption track is created (see section 5).
- `playback_policies`: set explicitly, as above. The API reference notes that without one "the asset will have no playback IDs and will therefore not be playable."

### The rates (pay as you go, first volume tier, read 2026-11-29 from the pricing overview)

Encoding (input), per minute of video uploaded, charged once:

| Quality | Up to 720p | 1080p |
|---|---|---|
| basic | $0 ("free at all resolutions, on-demand only") | $0 |
| plus | $0.025000 | $0.031250 |
| premium | $0.037500 | $0.046875 |

Storage, per minute per month, "prorated by the percentage of the month that the video is stored":

| Quality | Up to 720p | 1080p |
|---|---|---|
| basic and plus | $0.002400 | $0.003000 |
| premium | $0.003600 | $0.004500 |

"Basic quality level assets have a minimum storage charge of one month and are prorated thereafter."

Delivery, per minute delivered, after the first 100,000 minutes each month which are free "regardless of quality or resolution":

| Quality | Up to 720p | 1080p |
|---|---|---|
| basic and plus | $0.000800 | $0.001000 |
| premium | $0.001200 | $0.001500 |

Volume tiers step these down (encoding after 5,000 minutes per month; storage after 50,000; delivery after 500,000). None of them are reached in this estimate, so the first-tier rates above are the ones that apply. The pricing page calls them "first-tier list rates - a ceiling; volume discounts only make it lower".

Three rules from the pricing docs that shape how the minutes are counted:

- Delivery is billed on minutes delivered, not watched: "if a segment of video is delivered, it is charged, even if the viewer doesn't actually watch the video." The estimating guide's example bills a viewer who watched 5 minutes with 1 minute preloaded as 6 minutes.
- Views do not matter, minutes do: per the estimating guide, ten people watching 1 minute each equals one person watching 10 minutes.
- Delivery is billed at the resolution the viewer receives, not the upload resolution. The 1080p rate is therefore the ceiling for a 1080p-capped asset; a phone that receives a 720p rendition is billed in the up-to-720p tier.

## 2. Free tier, credit, signed playback and thumbnails

Pay as you go, as the pricing page states it on 2026-11-29: "No platform fee, no per-seat fee. No credit card to start." Two allowances come with it:

- "100,000 delivery minutes free every month" (changelog of 2025-05-01: PAYG accounts "now benefit from 100,000 minutes of free video delivery"). Since 2025-07-17 these "work across all resolutions and all qualities"; before that they covered up to 1080p only.
- "$20 monthly usage credit on pay as you go". The pricing overview: "Credits apply to invoices at published usage rates. Usage above the credit is billed at pay-as-you-go rates." The 2025-05-01 Free Plan post describes the no-card Free Plan as carrying the free delivery minutes, and the $20 of monthly usage credits as arriving "after adding a credit card". The pricing overview does not say whether unused credit rolls over; the plain reading of "monthly" is that it does not.

Pre-paid plans, for scale: "Launch is $20/mo for $100 credit; Scale is $500/mo for $1,000." The Free Plan post's advice: "once you're spending $40 or more a month, you should also check out the Launch Pre-pay credits". Custom contracts "begin at $3,000/month".

Basic-quality encoding is free at every resolution, which is the third allowance and the one that matters most here.

Signed playback: the pricing page lists "Signed URLs, domain and referrer restriction" among the features included with Mux Video, with no price beside it, and the secure-playback guide says nothing about cost. Signing keys are created in the dashboard or System API; "You probably only need one signing key active at a time, but you can create multiple." A delivered minute behind a signed URL is billed at the same delivery rate as a public one; no page distinguishes them. So signed playback costs nothing beyond the delivery it protects.

Thumbnails (image.mux.com): no current pricing page lists a charge for them, and none lists them as a line item either way. The only Mux-authored cost statement found is a 2021 blog post: "Mux will dynamically generate and cache the thumbnail at no extra cost." Storyboards were described in 2020 as "free for our Mux Video developer community". The images guide gives a usage cap rather than a price: "a default limit of 1 thumbnail and 1 GIF for every 10 seconds of duration per asset" (an 8-minute lesson therefore allows 48 distinct thumbnails). Do not confuse this with the Mux Robots "Find best thumbnails" workflow on the pricing page ($0.0400 per job plus $0.0025 per minute), which is an AI ranking job, not the image endpoint. For a `signed` playback id, image requests also need a token: "If your `playback_id` is `signed`, you will need to also sign requests made for images and animated GIFs." This app's token carries only `aud: 'v'` (video), so PAID lessons get no poster or storyboard today and generate no image requests; FREE lessons, which the web player receives by playback id, get the player's poster frame and storyboard scrubbing, which is where this app's image.mux.com traffic comes from. At the 2021 statement, that traffic is free; see Open questions for the caveat.

Mux Data is listed as included for video hosted on Mux. The web player sends `metadata={{ video_id, video_title }}`, so it is in use and costs nothing extra.

## 3. One course: 8 lessons of 8 minutes

Assumptions, stated once: account default `video_quality` is `basic`; `max_resolution_tier` is the default `1080p`; the upload is a single 1080p master per lesson, so the 1080p basic rates apply as a ceiling; the course is uploaded once and stored for the whole month; each member watches each lesson end to end, and the repeat-view case assumes each member watches each lesson 1.5 times in the month; rates are the first-tier PAYG rates read 2026-11-29. Preload and buffering are not added to the delivered minutes; the sensitivity below shows how much headroom there is for them.

Stored minutes: 8 lessons x 8 minutes = 64 minutes.

Encoding, once at upload: 64 minutes x $0.00 (basic) = $0.00.

Storage, per month: 64 minutes x $0.0030 = $0.192 per month. Basic's one-month minimum means the first month is charged in full even if the upload lands mid-month.

Delivery, per month, each member watching each lesson once (64 minutes per member):

| Members | Minutes delivered | Against 100,000 free | Billable minutes | Delivery cost | List value if there were no free minutes |
|---|---|---|---|---|---|
| 50 | 50 x 64 = 3,200 | 3.2% used | 0 | $0.00 | 3,200 x $0.001 = $3.20 |
| 150 | 150 x 64 = 9,600 | 9.6% used | 0 | $0.00 | $9.60 |
| 300 | 300 x 64 = 19,200 | 19.2% used | 0 | $0.00 | $19.20 |

Delivery with the 1.5x repeat assumption (96 minutes per member):

| Members | Minutes delivered | Against 100,000 free | Billable minutes | Delivery cost | List value |
|---|---|---|---|---|---|
| 50 | 50 x 64 x 1.5 = 4,800 | 4.8% | 0 | $0.00 | $4.80 |
| 150 | 150 x 64 x 1.5 = 14,400 | 14.4% | 0 | $0.00 | $14.40 |
| 300 | 300 x 64 x 1.5 = 28,800 | 28.8% | 0 | $0.00 | $28.80 |

Monthly total, every row: $0.00 encoding + $0.192 storage + $0.00 delivery = $0.19 of usage, which the $20 monthly credit covers. Expected invoice: $0.00.

Headroom: one course's free delivery runs out at 100,000 / 64 = 1,562 full passes per month, which at 1.5x repeats is about 1,042 members.

## 4. Three courses: 24 lessons of 8 minutes

Same assumptions. Stored minutes: 24 x 8 = 192 minutes.

Encoding, once: 192 x $0.00 = $0.00.

Storage, per month: 192 x $0.0030 = $0.576 per month.

Delivery, once each (192 minutes per member):

| Members | Minutes delivered | Against 100,000 free | Billable minutes | Delivery cost | List value |
|---|---|---|---|---|---|
| 50 | 50 x 192 = 9,600 | 9.6% | 0 | $0.00 | $9.60 |
| 150 | 150 x 192 = 28,800 | 28.8% | 0 | $0.00 | $28.80 |
| 300 | 300 x 192 = 57,600 | 57.6% | 0 | $0.00 | $57.60 |

Delivery at 1.5x repeats (288 minutes per member):

| Members | Minutes delivered | Against 100,000 free | Billable minutes | Delivery cost | List value |
|---|---|---|---|---|---|
| 50 | 50 x 192 x 1.5 = 14,400 | 14.4% | 0 | $0.00 | $14.40 |
| 150 | 150 x 192 x 1.5 = 43,200 | 43.2% | 0 | $0.00 | $43.20 |
| 300 | 300 x 192 x 1.5 = 86,400 | 86.4% | 0 | $0.00 | $86.40 |

Monthly total, every row: $0.00 + $0.576 + $0.00 = $0.58 of usage, inside the $20 credit. Expected invoice: $0.00.

The second and third course therefore add $0.19 per month of storage each and nothing else, until delivery crosses the free allowance.

Where the allowance runs out with three courses: 100,000 / 192 = 521 full passes per month. At 1.5x repeats that is about 347 members; at 2x, 260; at 3x, 174. The 300-member, 1.5x row above sits at 86% of the allowance, so a preload overhead of 16% or a slightly heavier repeat rate tips it over. Past the line, each extra 1,000 delivered minutes costs $1.00 at the 1080p rate ($0.80 if the viewer received 720p):

- 300 members, 2.0x: 300 x 192 x 2 = 115,200 minutes; 15,200 billable x $0.001 = $15.20; plus $0.58 storage = $15.78, still inside the $20 credit, invoice $0.00.
- 300 members, 3.0x: 172,800 minutes; 72,800 billable x $0.001 = $72.80; plus $0.58 = $73.38; after the $20 credit, invoice about $53.38. At that spend the Launch plan ($20 for $100 of usage) would cover it for $20.

If the account default turned out to be `plus` rather than `basic`: encoding becomes 64 x $0.03125 = $2.00 one time for one course and 192 x $0.03125 = $6.00 one time for three; storage and delivery rates are identical to basic since 2025-07-17 ("we've aligned basic storage pricing with plus storage pricing"). Each re-upload of a lesson pays its encoding again.

## 5. What changes the shape

Minimum fees: none found. The pricing page says "No platform fee, no per-seat fee. No credit card to start." and the pricing overview says "We don't have a minimum or round to the nearest minute" and "You pay for the exact number of seconds of video." The one floor is per asset: "Basic quality level assets have a minimum storage charge of one month and are prorated thereafter." Plus has no such minimum. For an 8-minute basic asset that floor is 8 x $0.0030 = $0.024.

Replaced assets left in Mux: this app retires the old playback id at `video.upload.asset_created` and leaves the previous asset in the account (`apps/api/src/webhooks/webhooks.service.ts:845-846`: "The previous asset is left in the Mux account; deleting it is destructive and is the owner's call in the dashboard."). Each such asset keeps accruing storage. Per 8-minute replaced asset: 8 x $0.0030 = $0.024 per month at the full rate. Automatic Cold Storage, which the 2025-07-17 post says is "enabled by default" for every self-service customer, lowers it once the asset stops being played: "An asset transitions to `Infrequent` if it has not been played in the last 30 days" (40% off, $0.0018 per minute, so $0.0144 per asset per month) and "to `Cold` if it has not been played in the last 90 days" (60% off, $0.0012, so $0.0096). A retired asset is by construction never played again, so it drifts to the cold rate within three months. Replacing every lesson in three courses once leaves 192 extra minutes: $0.576 per month at first, $0.346 after a month, $0.230 from the fourth month on. Replace them twice and double it. This is small but it is the one line that only grows; deleting a retired asset in the dashboard is the only thing that stops it, and the pricing overview says nothing specific about deletion beyond proration by time stored. Note also the mirror image: "When an asset is first created, it instantly transitions into the `Cold` tier until the first time it is played," so a lesson uploaded ahead of launch sits at the cold rate until a member opens it.

Generated captions: Mux's on-demand auto-generated captions are the `generated_subtitles` option and the captions guide says "There is no additional charge for this feature." It is "included as part of the standard encoding and storage charges for Mux Video assets"; the pricing page repeats "On-demand auto-generated captions in Mux Video are free and are not Robots." The only cost note is for contract customers backfilling large libraries, which does not apply. This app does not request them: `generated_subtitles` lives in `new_asset_settings.inputs[].generated_subtitles` and the upload body sends no `inputs` at all. Adding captions is therefore a code change (one `inputs` entry with `generated_subtitles: [{ language_code: 'en', name: 'English' }]` in the upload request, or a one-off `generate-subtitles` call against each existing asset's audio track) with a $0 price. Two cost notes beside it: the caption track's `video.asset.track.ready` webhook arrives separately from `video.asset.ready`, and a member streaming captions is not billed extra for them (the `v` token audience covers "video and captions"). If the filming plan wants higher-accuracy captions, the pricing page's Mux Robots "Generate premium captions" workflow is $0.0050 per minute (500 units per minute); three courses are 192 x 500 = 96,000 units, inside the 100,000 free Robots units per month, so even that would be $0 for a one-time pass over the catalogue, and $0.96 at list.

Resolution: filming at 720p instead of 1080p lowers storage to $0.0024 and delivery to $0.0008 per minute - at this scale a difference of cents. Filming in 4K changes nothing unless someone sets `max_resolution_tier` above the default, which the app does not, and at 2160p storage is $0.0096 and delivery $0.0032 per minute.

Static renditions (downloadable MP4s): not requested by the app, and since 2025-07-17 "a paid add-on for all self-service accounts". Leave them off unless downloads become a requirement.

## What this app's code sets

`apps/api/src/mux/mux-direct-upload.service.ts:19-21`, the playback policy rule:

```ts
export function playbackPolicyForAccessLevel(accessLevel: string): 'public' | 'signed' {
  return accessLevel === 'PAID' ? 'signed' : 'public';
}
```

`apps/api/src/mux/mux-direct-upload.service.ts:64-66`, the stated omission:

```
 * preflight from it. `video_quality` and `timeout` are deliberately not set:
 * the first is an account-level choice with billing consequences, and the
 * account default applies to both.
```

`apps/api/src/mux/mux-direct-upload.service.ts:74-80`, the whole request body, and `:85` the endpoint:

```ts
    const body = {
      cors_origin: input.corsOrigin,
      new_asset_settings: {
        playback_policies: [playbackPolicyForAccessLevel(input.accessLevel)],
        passthrough: input.lessonId,
      },
    };
    ...
      response = await fetch(`${MUX_API_BASE_URL}/video/v1/uploads`, {
```

Mux fields this body does not set, and the default that therefore applies (API reference read 2026-11-29): `video_quality` (account default from the dashboard Settings pane; `basic` for accounts created after 2024-08-28), `max_resolution_tier` (`1080p`), `encoding_tier` (deprecated, unused), `static_renditions` and `mp4_support` (none), `inputs[].generated_subtitles` (none), `normalize_audio` (false), `master_access` (none), `meta` (none), `test` (false), `timeout` (3600 seconds).

`apps/api/src/admin/admin.service.ts:314-318`, the only caller, which passes the saved lesson's tier and the web app origin:

```ts
    const upload = await this.muxUploads.createDirectUpload({
      lessonId: lesson.id,
      accessLevel: lesson.accessLevel,
      corsOrigin: uploadCorsOrigin(process.env.WEB_APP_URL),
    });
```

`apps/api/src/content/lesson-presentation.ts:66-71`, the signed playback token: audience `v` only, four-hour expiry, so no thumbnail (`t`), GIF (`g`) or storyboard (`s`) token is ever minted for a PAID lesson:

```ts
  const payload = {
    aud: 'v',
    sub: playbackId,
    exp: now + 60 * 60 * 4,
    nbf: now - 30,
  };
```

`apps/diaz-ondemand-web/app/lesson/[id]/page.tsx:433-470`, the web player: `playbackId` is passed only when the source is not signed (FREE lessons), which is what gives those lessons "the poster frame, storyboard scrubbing and redundant-stream delivery the player derives from an id" (`:444-446`); PAID lessons get `src` alone. `apps/mobile/src/mobile-app.tsx:2` plays the `playbackUrl` through `expo-av` and requests no images.

`apps/api/src/webhooks/webhooks.service.ts:839-846`, the replacement rule that leaves the previous asset in Mux:

```
   * This is also where a replaced video is retired. A lesson that already
   * played something keeps playing it until this moment - a pending upload
   * changes nothing for members - and now drops its playback id, exactly as the
   * FREE -> PAID flip does: ...
   * The previous asset is left in the Mux account; deleting it is destructive
   * and is the owner's call in the dashboard.
```

## Open questions

1. The account's actual default `video_quality`. Mux states `basic` for accounts created after 2024-08-28 and `plus` for older ones, and an admin can change it in the dashboard Settings pane. The code cannot see it and this research did not touch the Mux account. If it is `plus`, add $2.00 per course of one-time encoding; nothing else moves. The owner can confirm it in the dashboard, or by reading `video_quality` off any asset the app has created.
2. Whether the account is on the no-card Free Plan or on pay as you go with a card. The 100,000 free delivery minutes come with both; the $20 monthly credit is described as arriving "after adding a credit card". At the launch shape the difference is the $0.19 to $0.58 per month of storage.
3. Thumbnail pricing. No current Mux pricing page lists image.mux.com requests either as free or as a charge; the only statement is a 2021 blog post saying "no extra cost". The images guide's rate cap (1 thumbnail and 1 GIF per 10 seconds of asset duration) is the only current constraint found. Treat thumbnails as free with that caveat.
4. Whether Automatic Cold Storage is on for this account. Mux's 2025-07-17 post says every self-service customer has it enabled by default, and older accounts opt in from organization settings. The pricing overview does not state the default. It only lowers the retired-asset line, so the estimate's full-rate storage figure is the upper bound either way.
5. Preload overhead. Mux bills delivered rather than watched minutes but publishes no typical overhead figure. The three-course, 300-member, 1.5x case leaves 13,600 minutes (about 16%) of headroom under the free allowance before any delivery is billed.
6. The published rates are the first-tier "ceiling" and Mux says "rates can change" and that the pricing page is undated. Re-read https://www.mux.com/docs/pricing/overview before quoting these numbers after today.
