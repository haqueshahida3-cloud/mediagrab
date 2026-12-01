"""Comment analytics: sentiment, emoji, activity, timeline, top comments and reply analysis.

Pure functions over comment records that were retrieved from a platform. Nothing here invents data:
every number is derived from the records passed in, every result reports how many records it looked at,
and anything that cannot be computed from the available fields is returned as ``None``/``insufficient_data``
rather than as a zero or a guess.

Record shape (produced by ``comments.py``; every field except ``id`` is optional and may be ``None``):

    id, text, author, author_handles, avatar, created_at (ISO 8601, UTC), likes, replies,
    verified, permalink, parent_id, is_reply, source
"""
from __future__ import annotations

import re
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Iterable

from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

# ---------------------------------------------------------------------------- sentiment

# One shared, read-only analyzer. VADER is a lexicon + rule engine (negation, intensifiers, ALL CAPS,
# punctuation emphasis) — deterministic, no network, no per-request cost, and it returns the same score for
# the same text, which is what makes the estimate reproducible in tests.
_ANALYZER = SentimentIntensityAnalyzer()

# VADER thresholds. Documented in the UI so a user can see why a comment landed where it did.
POS_THRESHOLD = 0.05
NEG_THRESHOLD = -0.05
NEUTRAL_BAND = 0.35         # compound inside ±0.35 with no strong words reads as neutral ("nice", "wow, ok")
MIXED_MIN_SPREAD = 0.45     # VADER scores a short clause like "the audio is terrible" at -0.48;
                            # requiring 0.5 missed the most common mixed sentence ("great, but terrible")
MIXED_MIN_TEXT = 25         # short "ok, thanks" is not "mixed"

_WORD_RE = re.compile(r"[A-Za-z']+")
_CLAUSE_SPLIT = re.compile(r"[,;.!?]+|\bbut\b|\bhowever\b|\bthough\b", re.IGNORECASE)

# Unicode emoji ranges that matter for comment text: dingbats, emoticons, transport, symbols,
# plus the regional-indicator pairs used for flags. Compiled once.
_EMOJI_RANGES = [
    (0x1F300, 0x1F5FF), (0x1F600, 0x1F64F), (0x1F680, 0x1F6FF), (0x1F700, 0x1F77F),
    (0x1F900, 0x1F9FF), (0x1FA70, 0x1FAFF), (0x2600, 0x27BF), (0x2B00, 0x2BFF),
    # ❤ U+2764 and 💯 U+1F4AF sit outside the pictographic blocks above
    (0x2764, 0x2764), (0x2049, 0x2049), (0x203C, 0x203C), (0x2122, 0x2122),
    (0x1F000, 0x1F0FF), (0x1F100, 0x1F1FF),
]
_EMOJI_SKIP = {0xFE0F, 0x200D, 0x20E3}   # variation selector, zero-width joiner, keycap
_TONE_RE = re.compile("[\U0001F3FB-\U0001F3FF]")

# A small, honest polarity grouping: only emoji whose meaning is unambiguous get a label. Everything else is
# reported as "neutral" and simply not counted in the positive/negative split.
_EMOJI_POLARITY = {
    "❤": "positive", "♥": "positive", "😍": "positive", "🥰": "positive", "😊": "positive", "😀": "positive",
    "😁": "positive", "😂": "positive", "🤣": "positive", "👍": "positive", "🙌": "positive", "👏": "positive",
    "🔥": "positive", "💯": "positive", "✨": "positive", "🎉": "positive", "🙏": "positive", "💪": "positive",
    "😘": "positive", "🥳": "positive", "👌": "positive", "😎": "positive", "🤩": "positive", "💖": "positive",
    "😢": "negative", "😭": "negative", "😡": "negative", "😠": "negative", "🤬": "negative", "👎": "negative",
    "💔": "negative", "😞": "negative", "😔": "negative", "😩": "negative", "😫": "negative", "🤮": "negative",
    "😴": "negative", "🙄": "negative", "😤": "negative", "😱": "negative", "🤢": "negative", "🖕": "negative",
}


def classify_text(text: str | None) -> dict | None:
    """Sentiment for one comment. Returns ``None`` when there is no analysable text.

    ``label`` is one of positive / negative / neutral / mixed. ``score`` is VADER's compound score in
    [-1, 1]. ``estimated`` is always True: this is lexical analysis of the text, not a platform metric.
    """
    clean = (text or "").strip()
    words = _WORD_RE.findall(clean)
    if not words and not emoji_list(clean):
        return None
    scores = _ANALYZER.polarity_scores(clean)
    compound = round(float(scores["compound"]), 4)

    # Thresholds, stated so the UI can explain them:
    #   |compound| < 0.35 and no strong wording  -> neutral ("ok", "nice", "meh")
    #   >= 0.05 positive / <= -0.05 negative     -> positive / negative, once the weight test passes
    label = "neutral"
    if compound >= POS_THRESHOLD:
        # a bare "nice"/"thanks" carries no real weight; praise needs to be a little more than that
        strong = any(_ANALYZER.polarity_scores(w)["compound"] >= 0.45 or w.isupper() and len(w) > 2 for w in words)
        label = "positive" if (compound >= NEUTRAL_BAND or strong or "!" in clean) else "neutral"
    elif compound <= NEG_THRESHOLD:
        label = "negative" if compound <= -NEUTRAL_BAND * 0.6 else "neutral"

    # "mixed" only when the text is long enough and genuinely swings both ways
    if len(clean) >= MIXED_MIN_TEXT:
        clauses = [c.strip() for c in _CLAUSE_SPLIT.split(clean) if _WORD_RE.search(c or "")]
        if len(clauses) > 1:
            cs = [_ANALYZER.polarity_scores(c)["compound"] for c in clauses]
            if cs and max(cs) >= MIXED_MIN_SPREAD and min(cs) <= -MIXED_MIN_SPREAD:
                label = "mixed"

    return {
        "label": label,
        "score": compound,
        "estimated": True,
        "engine": "vaderSentiment 3.3.2 (lexicon + negation/intensifier rules)",
    }


def sentiment_overview(comments: Iterable[dict], examples: int = 3) -> dict:
    """Distribution + representative comments for a set of records.

    ``analyzed`` and ``with_text`` are reported separately from ``total`` so the UI can say
    "of 120 retrieved comments, 118 had analysable text".
    """
    comments = list(comments)
    total = len(comments)
    labelled: list[tuple[dict, dict]] = []
    for c in comments:
        sent = classify_text(c.get("text"))
        if sent:
            labelled.append((c, sent))

    counts = Counter(s["label"] for _, s in labelled)
    analyzed = len(labelled)
    dist = {k: counts.get(k, 0) for k in ("positive", "negative", "neutral", "mixed")}
    pct = {k: (round(v * 100 / analyzed, 1) if analyzed else 0.0) for k, v in dist.items()}

    # one representative comment per class: strongest score first, tie-break by engagement
    picks: dict[str, list[dict]] = {}
    for label in ("positive", "negative", "neutral", "mixed"):
        group = [(c, s) for c, s in labelled if s["label"] == label]
        group.sort(key=lambda cs: (abs(cs[1]["score"]), cs[0].get("likes") or 0), reverse=True)
        picks[label] = [
            {
                "id": c.get("id"),
                "text": (c.get("text") or "")[:280],
                "author": c.get("author"),
                "score": s["score"],
                "likes": c.get("likes"),
                "permalink": c.get("permalink"),
            }
            for c, s in group[:examples]
        ]

    mean = round(sum(s["score"] for _, s in labelled) / analyzed, 4) if analyzed else None
    dominant = max(dist.items(), key=lambda kv: kv[1])[0] if analyzed and max(dist.values()) else None

    return {
        "analyzed": analyzed,
        "total": total,
        "with_text": sum(1 for c in comments if (c.get("text") or "").strip()),
        "distribution": dist,
        "percentages": pct,
        "mean_score": mean,
        "dominant": dominant,
        "examples": picks,
        "estimated": True,
        "note": ("Estimated from the text of the retrieved comments with a lexicon model — not a platform "
                 "metric and not a judgement about the author."),
        "thresholds": {"positive": POS_THRESHOLD, "negative": NEG_THRESHOLD, "mixed_min_spread": MIXED_MIN_SPREAD},
    }


# ---------------------------------------------------------------------------- emoji

def emoji_list(text: str | None) -> list[str]:
    """Every emoji occurrence in ``text``, in order, skin tones stripped, ZWJ sequences kept whole."""
    if not text:
        return []
    out: list[str] = []
    text = _TONE_RE.sub("", text)
    i, n = 0, len(text)
    while i < n:
        cp = ord(text[i])
        if not any(lo <= cp <= hi for lo, hi in _EMOJI_RANGES):
            i += 1
            continue
        seq = text[i]
        j = i + 1
        # Consume only what *belongs* to this emoji: ZWJ chains (👨‍👩‍👧), a flag's second regional
        # indicator, and keycap/variation selectors. A following independent emoji is a separate occurrence —
        # "😂😂😂" is three, not one.
        while j < n:
            nxt = ord(text[j])
            if nxt == 0x200D and j + 1 < n:
                seq += text[j] + text[j + 1]
                j += 2
                continue
            if nxt in (0xFE0F, 0x20E3):
                seq += text[j]
                j += 1
                continue
            if 0x1F1E6 <= ord(seq[0]) <= 0x1F1FF and 0x1F1E6 <= nxt <= 0x1F1FF and len(seq) == 1:
                seq += text[j]   # regional indicator pair = one flag
                j += 1
                continue
            break
        # drop lone modifiers (a bare VS16, ZWJ or keycap is not an emoji on its own)
        if not all(ord(ch) in _EMOJI_SKIP or ord(ch) == 0x200D for ch in seq):
            out.append(seq)
        i = j
    return out


def emoji_overview(comments: Iterable[dict], top: int = 12) -> dict:
    """Frequency of real emoji occurrences across the retrieved comments."""
    comments = list(comments)
    counter: Counter[str] = Counter()
    per_comment: list[int] = []
    comments_with = 0
    for c in comments:
        found = emoji_list(c.get("text"))
        if found:
            comments_with += 1
            per_comment.append(len(found))
            counter.update(found)

    total_occurrences = sum(counter.values())
    ranked = [
        {
            "emoji": e,
            "count": n,
            "share": round(n * 100 / total_occurrences, 1) if total_occurrences else 0.0,
            "polarity": _EMOJI_POLARITY.get(e),
        }
        for e, n in counter.most_common(top)
    ]
    pos = sum(n for e, n in counter.items() if _EMOJI_POLARITY.get(e) == "positive")
    neg = sum(n for e, n in counter.items() if _EMOJI_POLARITY.get(e) == "negative")
    return {
        "total_occurrences": total_occurrences,
        "unique": len(counter),
        "comments_with_emoji": comments_with,
        "comments_total": len(comments),
        "share_of_comments": round(comments_with * 100 / len(comments), 1) if comments else 0.0,
        "top": ranked,
        "avg_per_emoji_comment": round(sum(per_comment) / len(per_comment), 2) if per_comment else 0.0,
        "polarity": {
            "positive": pos,
            "negative": neg,
            "neutral": total_occurrences - pos - neg,
            "note": "Only emoji with an unambiguous meaning are grouped; the rest count as neutral.",
        },
    }


# ---------------------------------------------------------------------------- time helpers

def parse_ts(value) -> datetime | None:
    """Parse the timestamps platforms return (ISO 8601 / epoch seconds) into aware UTC datetimes."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(float(value), tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            return None
    text = str(value).strip()
    if not text:
        return None
    if text.isdigit():
        return parse_ts(int(text))
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
            try:
                dt = datetime.strptime(text, fmt)
                break
            except ValueError:
                continue
        else:
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _timestamped(comments: Iterable[dict]) -> list[tuple[dict, datetime]]:
    out = []
    for c in comments:
        dt = parse_ts(c.get("created_at"))
        if dt:
            out.append((c, dt))
    return out


# ---------------------------------------------------------------------------- activity + timeline

def activity_overview(comments: Iterable[dict], days: int | None = None) -> dict:
    """Comments per day, newest/oldest retrieved, and change vs the previous period."""
    comments = _filter_days(list(comments), days)
    stamped = _timestamped(comments)
    if not comments:
        return {"available": False, "reason": "No comments were retrieved.",
                "retrieved": 0, "daily": [], "weekly": []}
    if not stamped:
        return {"available": False, "reason": "The retrieved comments have no timestamps, so activity over time "
                                              "cannot be computed.", "retrieved": len(comments), "daily": [],
                "weekly": []}

    per_day: Counter[str] = Counter()
    for _, dt in stamped:
        per_day[dt.date().isoformat()] += 1
    days_sorted = sorted(per_day)
    # fill gaps so a chart shows real quiet days instead of skipping them
    filled = []
    start = datetime.fromisoformat(days_sorted[0]).date()
    end = datetime.fromisoformat(days_sorted[-1]).date()
    cursor = start
    while cursor <= end and len(filled) < 400:
        key = cursor.isoformat()
        filled.append({"date": key, "count": per_day.get(key, 0)})
        cursor += timedelta(days=1)

    per_week: Counter[str] = Counter()
    for _, dt in stamped:
        y, w, _ = dt.isocalendar()
        per_week[f"{y}-W{w:02d}"] += 1
    weekly = [{"week": k, "count": v} for k, v in sorted(per_week.items())]

    last7 = [d["count"] for d in filled[-7:]]
    prev7 = [d["count"] for d in filled[-14:-7]]
    change = None
    if prev7 and sum(prev7) > 0:
        change = round((sum(last7) - sum(prev7)) * 100 / sum(prev7), 1)

    latest = max(stamped, key=lambda t: t[1])[1]
    return {
        "available": True,
        "retrieved": len(comments),
        "with_timestamps": len(stamped),
        "first_comment_at": min(dt for _, dt in stamped).isoformat(),
        "latest_comment_at": latest.isoformat(),
        "span_days": (max(dt for _, dt in stamped).date() - min(dt for _, dt in stamped).date()).days,
        "daily": filled,
        "weekly": weekly,
        "last_7_days": sum(last7),
        "previous_7_days": sum(prev7),
        "change_percent": change,
        "most_active_day": max(filled, key=lambda d: d["count"]) if filled else None,
        "note": "Counts describe the comments retrieved for this request, not every comment on the post.",
    }


def _filter_days(comments: list[dict], days: int | None) -> list[dict]:
    """Restrict to the most recent ``days`` of retrieved records (date-range filter for the timeline)."""
    if not days or days <= 0:
        return comments
    stamped = _timestamped(comments)
    if not stamped:
        return comments
    newest = max(dt for _, dt in stamped)
    cutoff = newest - timedelta(days=days)
    keep = {id(c) for c, dt in stamped if dt >= cutoff}
    # records without timestamps are kept: they still belong to the post, we just can't place them
    return [c for c in comments if id(c) in keep or not parse_ts(c.get("created_at"))]


def timeline_overview(comments: Iterable[dict], days: int | None = None) -> dict:
    """Hourly / daily / weekly buckets, peak period, and the precision that is actually available."""
    comments = _filter_days(list(comments), days)
    stamped = _timestamped(comments)
    if not stamped:
        return {
            "available": False,
            "reason": ("None of the retrieved comments has a timestamp, so a timeline cannot be generated."
                       if comments else "No comments were retrieved."),
            "buckets": {"hour": [], "day": [], "week": []},
        }

    hour: Counter[str] = Counter()
    day: Counter[str] = Counter()
    week: Counter[str] = Counter()
    weekday: Counter[int] = Counter()
    for _, dt in stamped:
        hour[f"{dt.hour:02d}:00"] += 1
        day[dt.date().isoformat()] += 1
        y, w, _ = dt.isocalendar()
        week[f"{y}-W{w:02d}"] += 1
        weekday[dt.weekday()] += 1

    names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    peak_day = max(day.items(), key=lambda kv: kv[1])
    peak_hour = max(hour.items(), key=lambda kv: kv[1])
    return {
        "available": True,
        "with_timestamps": len(stamped),
        "retrieved": len(comments),
        "buckets": {
            "hour": [{"key": k, "count": hour[k]} for k in sorted(hour)],
            "day": [{"key": k, "count": day[k]} for k in sorted(day)],
            "week": [{"key": k, "count": week[k]} for k in sorted(week)],
        },
        "weekday": [{"day": names[i], "count": weekday.get(i, 0)} for i in range(7)],
        "peak": {
            "day": {"key": peak_day[0], "count": peak_day[1]},
            "hour": {"key": peak_hour[0], "count": peak_hour[1]},
        },
        "precision": "hour" if len(stamped) >= 5 else "day",
        "note": "Buckets use UTC and only the comments retrieved for this request.",
    }


# ---------------------------------------------------------------------------- top comments

RANK_METRICS = {
    "likes": ("Most liked", "Ranked by the platform's like count on each comment."),
    "replies": ("Most replied", "Ranked by the platform's reply count on each comment."),
    "engagement": ("Most engaged", "Ranked by likes + 2 × replies, so a comment that started a conversation "
                                  "outranks one that was merely liked."),
}


def top_comments(comments: Iterable[dict], metric: str = "likes", limit: int = 5) -> dict:
    """Highest-engagement comments by a metric the platform actually provided.

    A comment with no metric value never outranks one with a value: missing is treated as unknown, and
    excluded from the ranking instead of being counted as zero.
    """
    comments = list(comments)
    metric = metric if metric in RANK_METRICS else "likes"
    label, explanation = RANK_METRICS[metric]

    def value(c: dict):
        likes, replies = c.get("likes"), c.get("replies")
        if metric == "engagement":
            if likes is None and replies is None:
                return None
            return (likes or 0) + 2 * (replies or 0)
        return likes if metric == "likes" else replies

    scored = [(c, value(c)) for c in comments]
    # A platform-provided 0 is real data (the comment genuinely has no likes); a missing value is not.
    ranked = [(c, v) for c, v in scored if v is not None]
    ranked.sort(key=lambda cv: (cv[1], parse_ts(cv[0].get("created_at")) or datetime.min.replace(tzinfo=timezone.utc)),
                reverse=True)
    return {
        "metric": metric,
        "label": label,
        "explanation": explanation,
        "considered": len(comments),
        "with_metric": len(ranked),
        "ranking_available": bool(ranked),
        "reason": None if ranked else f"The retrieved comments have no {metric} data from the platform.",
        "items": [
            {
                "id": c.get("id"), "text": (c.get("text") or "")[:280], "author": c.get("author"),
                "avatar": c.get("avatar"), "verified": c.get("verified"), "created_at": c.get("created_at"),
                "likes": c.get("likes"), "replies": c.get("replies"), "permalink": c.get("permalink"),
                "value": v,
            }
            for c, v in ranked[:limit]
        ],
    }


# ---------------------------------------------------------------------------- replies

def reply_overview(comments: Iterable[dict], total_comments: int | None = None) -> dict:
    """Reply records vs platform reply counters — kept explicitly apart."""
    comments = list(comments)
    replies = [c for c in comments if c.get("is_reply") or c.get("parent_id")]
    top_level = [c for c in comments if not (c.get("is_reply") or c.get("parent_id"))]

    by_parent: Counter[str] = Counter()
    for r in replies:
        if r.get("parent_id"):
            by_parent[str(r["parent_id"])] += 1

    reported = sum(c.get("replies") or 0 for c in top_level)
    with_counter = [c for c in top_level if (c.get("replies") or 0) > 0]

    thread = []
    parents = {str(c.get("id")): c for c in top_level}
    for pid, n in by_parent.most_common(5):
        parent = parents.get(pid) or {}
        thread.append({
            "parent": {"id": pid, "text": (parent.get("text") or "")[:200], "author": parent.get("author"),
                       "likes": parent.get("likes"), "replies": parent.get("replies")},
            "retrieved_replies": [
                {"id": r.get("id"), "text": (r.get("text") or "")[:200], "author": r.get("author"),
                 "created_at": r.get("created_at"), "likes": r.get("likes")}
                for r in replies if str(r.get("parent_id")) == pid
            ][:3],
            "retrieved_count": n,
        })

    reply_sent = sentiment_overview(replies) if len(replies) >= 3 else None
    ratio = round(len(replies) / len(top_level), 2) if top_level and replies else None

    return {
        "retrieved_replies": len(replies),
        "top_level_retrieved": len(top_level),
        "platform_reported_replies": reported,
        "comments_reporting_replies": len(with_counter),
        "most_replied": [
            {"id": c.get("id"), "text": (c.get("text") or "")[:200], "author": c.get("author"),
             "replies": c.get("replies"), "likes": c.get("likes")}
            for c in sorted(with_counter, key=lambda c: c.get("replies") or 0, reverse=True)[:5]
        ],
        "replies_per_comment": ratio,
        "ratio_available": ratio is not None,
        "thread": thread,
        "reply_sentiment": reply_sent,
        "note": ("'platform_reported_replies' is the sum of the reply counters the platform returned — it is "
                 "not proof that we retrieved those replies. 'retrieved_replies' counts reply records we "
                 "actually received."),
        "total_retrieved_comments": total_comments if total_comments is not None else len(comments),
    }


# ---------------------------------------------------------------------------- whole report

def build_report(comments: Iterable[dict], *, days: int | None = None, top_metric: str = "likes",
                 platform_total: int | None = None, support: dict | None = None) -> dict:
    """The complete analysis the UI renders. Pure: same records in → same report out."""
    comments = list(comments)
    stamped = len(_timestamped(comments))
    report = {
        "retrieved": len(comments),
        "with_text": sum(1 for c in comments if (c.get("text") or "").strip()),
        "with_timestamps": stamped,
        "with_likes": sum(1 for c in comments if c.get("likes") is not None),
        "with_replies_counter": sum(1 for c in comments if c.get("replies") is not None),
        "platform_total": platform_total,
        "coverage": None,
        "top": {m: top_comments(comments, m) for m in RANK_METRICS},
        "sentiment": sentiment_overview(comments),
        "emoji": emoji_overview(comments),
        "activity": activity_overview(comments, days),
        "timeline": timeline_overview(comments, days),
        "replies": reply_overview(comments, len(comments)),
        "range_days": days,
        "support": support,
    }
    if platform_total:
        report["coverage"] = round(len(comments) * 100 / platform_total, 1)
    return report
