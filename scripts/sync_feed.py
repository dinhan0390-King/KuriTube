"""Sync KuriTube daily feed: keep the newest N long-form videos (>= minDurationSeconds) per channel."""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import yt_dlp

ROOT = Path(__file__).resolve().parent.parent
CHANNELS_PATH = ROOT / "config" / "channels.json"
FEED_PATH = ROOT / "config" / "feed.json"

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
CHANNEL_ID_RE = re.compile(r"^UC[A-Za-z0-9_-]{20,}$")


def slugify_group(name: str) -> str:
    nfd = unicodedata.normalize("NFD", name.strip().lower())
    stripped = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    slug = re.sub(r"[^a-z0-9]+", "-", stripped).strip("-")
    return slug or "nhom"


def extract_video_id(raw: str) -> str | None:
    text = raw.strip()
    if not text:
        return None
    if VIDEO_ID_RE.match(text):
        return text
    try:
        parsed = urlparse(text if text.startswith("http") else f"https://{text}")
        qs = parse_qs(parsed.query)
        v_param = qs.get("v", [None])[0]
        if v_param and VIDEO_ID_RE.match(v_param):
            return v_param
        parts = [p for p in parsed.path.split("/") if p]
        if "youtu.be" in parsed.netloc and parts and VIDEO_ID_RE.match(parts[0]):
            return parts[0]
        for marker in ("embed", "shorts", "live", "v"):
            if marker in parts:
                idx = parts.index(marker)
                if idx + 1 < len(parts) and VIDEO_ID_RE.match(parts[idx + 1]):
                    return parts[idx + 1]
    except Exception:
        pass
    return None


def extract_playlist_id(raw: str) -> str | None:
    text = raw.strip()
    if not text:
        return None
    candidate: str | None = None
    if re.match(r"^[A-Za-z0-9_-]{12,}$", text) and not text.startswith("UC"):
        candidate = text
    else:
        try:
            parsed = urlparse(text if text.startswith("http") else f"https://{text}")
            candidate = parse_qs(parsed.query).get("list", [None])[0]
        except Exception:
            return None
    if not candidate or candidate.startswith("RD"):
        return None
    return candidate


def extract_channel_id(raw: str) -> str | None:
    text = raw.strip()
    if not text:
        return None
    if CHANNEL_ID_RE.match(text):
        return text
    match = re.search(r"/channel/(UC[A-Za-z0-9_-]{20,})", text)
    return match.group(1) if match else None


def format_duration(seconds: int) -> str:
    total = max(0, int(seconds))
    h = total // 3600
    m = (total % 3600) // 60
    s = total % 60
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


def thumbnail_url(video_id: str) -> str:
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"


def load_previous_feed() -> dict[str, Any]:
    if not FEED_PATH.exists():
        return {}
    try:
        data = json.loads(FEED_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def main() -> None:
    config = json.loads(CHANNELS_PATH.read_text(encoding="utf-8"))
    prev_feed = load_previous_feed()

    prev_videos_by_group: dict[str, list[dict[str, Any]]] = {}
    prev_video_by_id: dict[str, dict[str, Any]] = {}
    for v in prev_feed.get("videos") or []:
        if isinstance(v, dict) and isinstance(v.get("id"), str):
            prev_video_by_id[v["id"]] = v
            gid = v.get("groupId")
            if isinstance(gid, str):
                prev_videos_by_group.setdefault(gid, []).append(v)

    app_title = str(config.get("appTitle") or "KuriTube").strip() or "KuriTube"
    min_duration = int(config.get("minDurationSeconds", 600))
    max_per_channel = int(config.get("maxVideosPerChannel", 15))

    blocked: set[str] = set()
    for raw in config.get("blockedVideoIds") or []:
        if isinstance(raw, str) and raw.strip():
            blocked.add(extract_video_id(raw) or raw.strip())

    flat_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "playlistend": 250,
        "ignoreerrors": True,
    }
    single_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": True,
    }

    videos: list[dict[str, Any]] = []
    seen: set[str] = set()
    group_meta: dict[str, dict[str, Any]] = {}
    summary_rows: list[str] = []

    def add_item(item: dict[str, Any]) -> bool:
        vid = item["id"]
        if vid in blocked or vid in seen:
            return False
        seen.add(vid)
        videos.append(item)
        return True

    # 1. Standalone videos (preserve manual order)
    with yt_dlp.YoutubeDL(single_opts) as ydl_single:
        for entry in config.get("videos") or []:
            if isinstance(entry, str):
                raw_ref = entry
                explicit_title = None
                explicit_group = None
            elif isinstance(entry, dict):
                raw_ref = str(entry.get("url") or entry.get("videoId") or "")
                explicit_title = (entry.get("title") or "").strip() or None
                explicit_group = (entry.get("group") or "").strip() or None
            else:
                continue

            vid = extract_video_id(raw_ref)
            if not vid or vid in blocked or vid in seen:
                continue

            prev = prev_video_by_id.get(vid, {})
            title = explicit_title or prev.get("title")
            duration_sec = prev.get("durationSeconds")
            channel_name = explicit_group or prev.get("channelName")

            if not title or duration_sec is None:
                info = ydl_single.extract_info(
                    f"https://www.youtube.com/watch?v={vid}",
                    download=False,
                )
                if isinstance(info, dict):
                    title = title or str(info.get("title") or "").strip() or "Video yêu thích"
                    channel_name = channel_name or str(info.get("uploader") or "").strip() or "Video đã chọn"
                    raw_dur = info.get("duration")
                    if isinstance(raw_dur, (int, float)) and raw_dur > 0:
                        duration_sec = int(raw_dur)

            group_name = explicit_group or channel_name or "Video đã chọn"
            group_id = f"group:{slugify_group(group_name)}"
            group_meta.setdefault(group_id, {"name": group_name, "icon": "🎵"})

            item: dict[str, Any] = {
                "id": vid,
                "title": title or "Video yêu thích",
                "channelName": channel_name or group_name,
                "groupId": group_id,
                "groupName": group_name,
                "thumbnail": thumbnail_url(vid),
            }
            if isinstance(duration_sec, (int, float)) and duration_sec > 0:
                sec_int = int(duration_sec)
                item["durationSeconds"] = sec_int
                item["durationText"] = format_duration(sec_int)

            add_item(item)

    # 2. Playlists & Channels
    with yt_dlp.YoutubeDL(flat_opts) as ydl:
        for idx, entry in enumerate(config.get("playlists") or []):
            if not isinstance(entry, dict):
                continue
            pl_id = extract_playlist_id(str(entry.get("playlistId") or entry.get("url") or ""))
            if not pl_id:
                continue
            group_name = str(entry.get("name") or f"Playlist {idx + 1}").strip()
            group_id = f"pl:{pl_id}"
            meta: dict[str, Any] = {
                "name": group_name,
                "icon": str(entry.get("icon") or "📚").strip() or "📚",
            }
            if entry.get("color"):
                meta["color"] = str(entry["color"]).strip()
            group_meta[group_id] = meta

            collected: list[dict[str, Any]] = []
            info = ydl.extract_info(f"https://www.youtube.com/playlist?list={pl_id}", download=False)
            for e in (info or {}).get("entries") or []:
                if not isinstance(e, dict):
                    continue
                vid = e.get("id")
                if not isinstance(vid, str) or not VIDEO_ID_RE.match(vid) or vid in blocked or vid in seen:
                    continue
                if e.get("live_status") in ("is_live", "is_upcoming"):
                    continue
                dur = e.get("duration")
                if isinstance(dur, (int, float)) and dur < min_duration:
                    continue
                item = {
                    "id": vid,
                    "title": str(e.get("title") or "Video YouTube").strip(),
                    "channelName": str(e.get("channel") or e.get("uploader") or group_name).strip(),
                    "groupId": group_id,
                    "groupName": group_name,
                    "thumbnail": thumbnail_url(vid),
                }
                if isinstance(dur, (int, float)) and dur > 0:
                    item["durationSeconds"] = int(dur)
                    item["durationText"] = format_duration(int(dur))
                collected.append(item)
                if len(collected) >= max_per_channel:
                    break

            if not collected and group_id in prev_videos_by_group:
                collected = prev_videos_by_group[group_id][:max_per_channel]
                status = "fallback-cache"
            elif (
                len(collected) < max_per_channel
                and len(prev_videos_by_group.get(group_id) or []) > len(collected)
            ):
                # Preserve existing videos if a runner IP is geo-restricted for this channel
                existing_ids = {x["id"] for x in collected}
                for prev_item in prev_videos_by_group[group_id]:
                    if prev_item.get("id") not in existing_ids:
                        collected.append(prev_item)
                        existing_ids.add(prev_item["id"])
                    if len(collected) >= max_per_channel:
                        break
                status = "merged-cache"
            else:
                status = "ok"

            for item in collected:
                add_item(item)
            summary_rows.append(f"{group_name:32} | {len(collected):2}/{max_per_channel} | {status}")

        for idx, entry in enumerate(config.get("channels") or []):
            if not isinstance(entry, dict):
                continue
            raw_ref = str(entry.get("channelId") or entry.get("url") or "").strip()
            cid = extract_channel_id(raw_ref)
            target_url = (
                f"https://www.youtube.com/channel/{cid}/videos"
                if cid
                else (raw_ref.rstrip("/") + "/videos" if raw_ref.startswith("http") else f"https://www.youtube.com/{raw_ref}/videos")
            )
            group_name = str(entry.get("name") or f"Kênh {idx + 1}").strip()
            group_id = f"ch:{cid}" if cid else f"ch:{slugify_group(group_name)}"
            meta = {
                "name": group_name,
                "icon": str(entry.get("icon") or "📺").strip() or "📺",
            }
            if entry.get("color"):
                meta["color"] = str(entry["color"]).strip()
            group_meta[group_id] = meta

            collected = []
            info = ydl.extract_info(target_url, download=False)
            for e in (info or {}).get("entries") or []:
                if not isinstance(e, dict):
                    continue
                vid = e.get("id")
                if not isinstance(vid, str) or not VIDEO_ID_RE.match(vid) or vid in blocked or vid in seen:
                    continue
                if e.get("live_status") in ("is_live", "is_upcoming"):
                    continue
                dur = e.get("duration")
                if not isinstance(dur, (int, float)) or dur < min_duration:
                    continue
                sec_int = int(dur)
                item = {
                    "id": vid,
                    "title": str(e.get("title") or "Video YouTube").strip(),
                    "channelName": group_name,
                    "groupId": group_id,
                    "groupName": group_name,
                    "thumbnail": thumbnail_url(vid),
                    "durationSeconds": sec_int,
                    "durationText": format_duration(sec_int),
                }
                collected.append(item)
                if len(collected) >= max_per_channel:
                    break

            if not collected and group_id in prev_videos_by_group:
                collected = prev_videos_by_group[group_id][:max_per_channel]
                status = "fallback-cache"
            elif (
                len(collected) < max_per_channel
                and len(prev_videos_by_group.get(group_id) or []) > len(collected)
            ):
                # Preserve existing videos if a runner IP is geo-restricted for this channel
                existing_ids = {x["id"] for x in collected}
                for prev_item in prev_videos_by_group[group_id]:
                    if prev_item.get("id") not in existing_ids:
                        collected.append(prev_item)
                        existing_ids.add(prev_item["id"])
                    if len(collected) >= max_per_channel:
                        break
                status = "merged-cache"
            else:
                status = "ok"

            for item in collected:
                add_item(item)

            if collected:
                durs = [int(x["durationSeconds"]) for x in collected if isinstance(x.get("durationSeconds"), int)]
                dur_range = f"{format_duration(min(durs))}..{format_duration(max(durs))}" if durs else "-"
                newest = collected[0]["title"][:44]
            else:
                dur_range = "-"
                newest = "-"
            summary_rows.append(
                f"{group_name:32} | {len(collected):2}/{max_per_channel} | {dur_range:15} | {status:14} | {newest}"
            )

    # Build group tabs with exact counts
    counts: dict[str, int] = {}
    for v in videos:
        gid = v["groupId"]
        counts[gid] = counts.get(gid, 0) + 1

    groups: list[dict[str, Any]] = [
        {"id": "all", "name": "Tất cả", "icon": "✨", "count": len(videos)}
    ]
    for gid, count in counts.items():
        if count <= 0:
            continue
        meta = group_meta.get(gid, {"name": gid})
        tab: dict[str, Any] = {
            "id": gid,
            "name": meta["name"],
            "count": count,
        }
        if meta.get("icon"):
            tab["icon"] = meta["icon"]
        if meta.get("color"):
            tab["color"] = meta["color"]
        groups.append(tab)

    comparable_new = {
        "appTitle": app_title,
        "minDurationSeconds": min_duration,
        "maxVideosPerChannel": max_per_channel,
        "groups": groups,
        "videos": videos,
    }
    comparable_old = {
        "appTitle": prev_feed.get("appTitle"),
        "minDurationSeconds": prev_feed.get("minDurationSeconds"),
        "maxVideosPerChannel": prev_feed.get("maxVideosPerChannel"),
        "groups": prev_feed.get("groups"),
        "videos": prev_feed.get("videos"),
    }

    if comparable_new == comparable_old and prev_feed.get("generatedAt"):
        generated_at = prev_feed["generatedAt"]
        changed = False
    else:
        generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        changed = True

    output = {
        "version": 1,
        "appTitle": app_title,
        "generatedAt": generated_at,
        "minDurationSeconds": min_duration,
        "maxVideosPerChannel": max_per_channel,
        "groups": groups,
        "videos": videos,
    }
    FEED_PATH.write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print("=== KuriTube Daily Feed Sync ===")
    for row in summary_rows:
        print(row)
    print(f"Total videos: {len(videos)} | Groups: {len(groups) - 1} | Changed: {changed}")


if __name__ == "__main__":
    main()
