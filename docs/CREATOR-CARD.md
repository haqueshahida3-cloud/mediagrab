# Creator card for video and photo results

Both video and gallery result renderers now pass the author record and current media metadata to `creator-card.js`. The card shows available avatar/name/handle, a source-provided verified badge, profile link, copy actions, profile follower/following counters, and an expandable source caption/hashtags.

Follower/following counts are author metrics. Likes/comments/views are labelled **This post — not account-wide totals** and are never presented as creator lifetime engagement. Missing numbers are omitted, not replaced with sample data or false zeroes. The backend only reads existing extraction fields; this adds no profile scraping or API-permission bypass. Coverage varies by platform, source post and upstream response. Avatar failures retain the initial-letter fallback.

This is unrelated to the removed MediaGrab login feature; `/account` remains unavailable. Facebook, Instagram, TikTok and X can use the card whenever the media response contains author metadata. Existing other-platform author metadata is preserved as well.

Validation includes backend normalization, both result-renderer call sites, English/Bengali rendering, genuine zero counts, absent metrics, profile-link/markup safety and no fabricated verification badge. Browser visual review and live platform metadata extraction remain unverified.
