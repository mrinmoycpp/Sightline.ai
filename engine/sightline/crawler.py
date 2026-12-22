"""SSRF-safe HTML parser and multi-page website crawler.

Every outbound HTTP(S) request goes exclusively through ``egeo.url_audit.guarded_fetch``
so DNS pinning, redirect revalidation, global-IP checks, byte caps, and timeouts apply
uniformly to main pages, sitemaps, robots.txt, llms.txt, internal links, and broken-link checks.
"""
from __future__ import annotations

import hashlib
import re
import time
import xml.etree.ElementTree as ET
from collections import deque
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib import robotparser
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

from egeo import url_audit
from egeo.url_audit import AuditError, BlockedTarget, FetchFailed, FetchResult, guarded_fetch, normalize_url

# Skip non-HTML binary assets when extracting crawlable internal links
_BINARY_EXTS = {
    ".pdf", ".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".ico",
    ".mp4", ".webm", ".mp3", ".wav", ".zip", ".gz", ".tar", ".rar",
    ".css", ".js", ".mjs", ".woff", ".woff2", ".ttf", ".eot", ".json", ".xml", ".csv",
}

# Drop common tracking parameters to prevent crawl traps
_TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "gclid", "fbclid", "msclkid", "ref", "mc_cid", "mc_eid",
}

_SKIP_TEXT_TAGS = {"script", "style", "noscript", "svg", "template"}


class PageInspector(HTMLParser):
    """Comprehensive single-pass HTML metadata, structure, link, image, and JSON-LD parser."""

    def __init__(self, base_url: str) -> None:
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.base_origin = _origin(base_url)

        self.title_parts: List[str] = []
        self.in_title = False
        self.meta_description: Optional[str] = None
        self.meta_robots: Optional[str] = None
        self.canonical: Optional[str] = None
        self.lang: Optional[str] = None
        self.viewport: Optional[str] = None
        self.open_graph: Dict[str, str] = {}
        self.twitter_card: Dict[str, str] = {}
        self.hreflang_count = 0

        self.headings: List[Dict[str, Any]] = []
        self._current_heading: Optional[int] = None
        self._heading_parts: List[str] = []

        self.internal_links: List[Dict[str, str]] = []
        self.external_links: List[Dict[str, str]] = []
        self._current_link_href: Optional[str] = None
        self._current_link_rel: str = ""
        self._link_text_parts: List[str] = []

        self.images: List[Dict[str, Any]] = []

        self.jsonld_blocks: List[Any] = []
        self.jsonld_errors: int = 0
        self._in_jsonld = False
        self._jsonld_parts: List[str] = []

        self._skip_depth = 0
        self._in_nav_footer = 0
        self._text_parts: List[str] = []
        self.paragraphs: List[str] = []
        self._in_p = False
        self._p_parts: List[str] = []
        self.list_items = 0
        self.tables = 0
        self.has_author_signal = False
        self.has_date_signal = False
        self.published_date: Optional[str] = None
        self.modified_date: Optional[str] = None
        self.has_faq_markup = False
        self.has_main_landmark = False
        self.has_nav_landmark = False
        self.has_footer_landmark = False
        self.has_form = False
        self.has_schema_microdata = False

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        a = {k.lower(): (v or "").strip() for k, v in attrs}

        if t == "html" and a.get("lang"):
            self.lang = a["lang"]
        if t == "main":
            self.has_main_landmark = True
        if t == "nav":
            self.has_nav_landmark = True
        if t == "footer":
            self.has_footer_landmark = True
        if t == "form":
            self.has_form = True
        if a.get("itemscope") is not None or a.get("itemtype"):
            self.has_schema_microdata = True
        if t in ("nav", "footer", "header"):
            self._in_nav_footer += 1

        if t == "script":
            stype = a.get("type", "").lower()
            if "ld+json" in stype:
                self._in_jsonld = True
                self._jsonld_parts = []
            else:
                self._skip_depth += 1
            return

        if t in _SKIP_TEXT_TAGS:
            self._skip_depth += 1
            return

        if t == "title" and not self.title_parts:
            self.in_title = True

        elif t == "meta":
            name = a.get("name", "").lower()
            prop = a.get("property", "").lower()
            content = a.get("content", "")
            if name == "description" and content and not self.meta_description:
                self.meta_description = content
            elif name == "robots" and content:
                self.meta_robots = content.lower()
            elif name == "viewport" and content:
                self.viewport = content
            elif name == "author" and content:
                self.has_author_signal = True
            elif name in ("article:published_time", "date", "pubdate") and content:
                self.has_date_signal = True
                self.published_date = self.published_date or content
            elif prop == "article:published_time" and content:
                self.has_date_signal = True
                self.published_date = self.published_date or content
            elif prop in ("article:modified_time", "og:updated_time") and content:
                self.has_date_signal = True
                self.modified_date = self.modified_date or content
            elif prop.startswith("og:") and content:
                self.open_graph[prop] = content
            elif name.startswith("twitter:") and content:
                self.twitter_card[name] = content

        elif t == "link":
            rel = a.get("rel", "").lower()
            href = a.get("href", "")
            if "canonical" in rel.split() and href and not self.canonical:
                self.canonical = urljoin(self.base_url, href)
            if "alternate" in rel.split() and a.get("hreflang"):
                self.hreflang_count += 1

        elif t in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._current_heading = int(t[1])
            self._heading_parts = []

        elif t == "a" and a.get("href"):
            href = a["href"]
            if not href.startswith(("javascript:", "mailto:", "tel:", "data:", "#")):
                self._current_link_href = urljoin(self.base_url, href)
                self._current_link_rel = a.get("rel", "").lower()
                self._link_text_parts = []

        elif t == "img":
            src = a.get("src", "") or a.get("data-src", "")
            alt = a.get("alt")
            self.images.append({
                "src": urljoin(self.base_url, src) if src else "",
                "alt": alt.strip() if alt is not None else None,
                "has_alt": bool(alt and alt.strip()),
                "has_dimensions": bool(a.get("width") and a.get("height")),
                "loading": a.get("loading", ""),
            })

        elif t == "p":
            self._in_p = True
            self._p_parts = []
        elif t == "li":
            self.list_items += 1
        elif t == "table":
            self.tables += 1
        elif t == "time":
            self.has_date_signal = True
            dt = a.get("datetime")
            if dt and not self.published_date:
                self.published_date = dt
        elif t == "details":
            self.has_faq_markup = True

        # Check author class/rel hints
        if a.get("rel", "").lower() == "author" or "author" in a.get("class", "").lower():
            self.has_author_signal = True

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "script":
            if self._in_jsonld:
                import json
                raw = "".join(self._jsonld_parts).strip()
                self._in_jsonld = False
                if raw:
                    try:
                        parsed = json.loads(raw)
                        self.jsonld_blocks.append(parsed)
                    except json.JSONDecodeError:
                        self.jsonld_errors += 1
            elif self._skip_depth > 0:
                self._skip_depth -= 1
            return
        if t in _SKIP_TEXT_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if t in ("nav", "footer", "header") and self._in_nav_footer > 0:
            self._in_nav_footer -= 1

        if t == "title":
            self.in_title = False
        elif t in ("h1", "h2", "h3", "h4", "h5", "h6") and self._current_heading is not None:
            txt = _clean_ws("".join(self._heading_parts))
            if txt:
                self.headings.append({"level": self._current_heading, "text": txt})
            self._current_heading = None
            self._heading_parts = []
        elif t == "a" and self._current_link_href:
            link_url = self._current_link_href.split("#", 1)[0]
            anchor = _clean_ws("".join(self._link_text_parts))[:120]
            entry = {"url": link_url, "text": anchor, "rel": self._current_link_rel}
            if _origin(link_url) == self.base_origin:
                self.internal_links.append(entry)
            elif link_url.startswith(("http://", "https://")):
                self.external_links.append(entry)
            self._current_link_href = None
            self._link_text_parts = []
        elif t == "p" and self._in_p:
            p_text = _clean_ws("".join(self._p_parts))
            if len(p_text.split()) >= 5:
                self.paragraphs.append(p_text)
            self._in_p = False
            self._p_parts = []

    def handle_data(self, data: str) -> None:
        if self._in_jsonld:
            self._jsonld_parts.append(data)
            return
        if self._skip_depth > 0:
            return
        if self.in_title:
            self.title_parts.append(data)
        if self._current_heading is not None:
            self._heading_parts.append(data)
        if self._current_link_href is not None:
            self._link_text_parts.append(data)
        if self._in_p:
            self._p_parts.append(data)
        if data.strip():
            self._text_parts.append(data)

    def jsonld_types(self) -> List[str]:
        types: List[str] = []
        def walk(node: Any) -> None:
            if isinstance(node, dict):
                t = node.get("@type")
                if isinstance(t, str) and t not in types:
                    types.append(t)
                elif isinstance(t, list):
                    for item in t:
                        if isinstance(item, str) and item not in types:
                            types.append(item)
                for key in ("@graph", "mainEntity", "itemListElement"):
                    if key in node:
                        walk(node[key])
            elif isinstance(node, list):
                for item in node:
                    walk(item)
        for blk in self.jsonld_blocks:
            walk(blk)
        return types

    def summary(self) -> Dict[str, Any]:
        full_text = _clean_ws(" ".join(self._text_parts))
        words = full_text.split()
        title = _clean_ws("".join(self.title_parts))
        sentences = [s.strip() for s in re.split(r"[.!?]+", full_text) if len(s.strip().split()) >= 3]
        avg_sentence_words = (sum(len(s.split()) for s in sentences) / len(sentences)) if sentences else 0.0
        syllables = sum(_estimate_syllables(w) for w in words[:800])
        sampled_words = max(1, min(len(words), 800))
        sampled_sents = max(1, len(sentences) * (sampled_words / max(1, len(words))))
        # Flesch Reading Ease estimate (bounded 0..100)
        flesch = max(0.0, min(100.0, 206.835 - 1.015 * (sampled_words / sampled_sents) - 84.6 * (syllables / sampled_words)))

        # Deduplicate links
        uniq_internal = list({l["url"]: l for l in self.internal_links if l["url"]}.values())
        uniq_external = list({l["url"]: l for l in self.external_links if l["url"]}.values())

        return {
            "title": title,
            "title_length": len(title),
            "meta_description": self.meta_description or "",
            "meta_description_length": len(self.meta_description or ""),
            "meta_robots": self.meta_robots or "",
            "canonical": self.canonical or "",
            "lang": self.lang or "",
            "viewport": self.viewport or "",
            "open_graph": self.open_graph,
            "twitter_card": self.twitter_card,
            "hreflang_count": self.hreflang_count,
            "headings": self.headings,
            "h1_list": [h["text"] for h in self.headings if h["level"] == 1],
            "internal_links": uniq_internal,
            "external_links": uniq_external,
            "internal_link_count": len(uniq_internal),
            "external_link_count": len(uniq_external),
            "images": self.images,
            "image_count": len(self.images),
            "images_missing_alt": sum(1 for im in self.images if not im["has_alt"]),
            "images_missing_dimensions": sum(1 for im in self.images if not im["has_dimensions"]),
            "jsonld_blocks": self.jsonld_blocks,
            "jsonld_types": self.jsonld_types(),
            "jsonld_errors": self.jsonld_errors,
            "has_schema_microdata": self.has_schema_microdata,
            "has_faq_markup": self.has_faq_markup,
            "has_author_signal": self.has_author_signal,
            "has_date_signal": self.has_date_signal,
            "published_date": self.published_date,
            "modified_date": self.modified_date,
            "has_main_landmark": self.has_main_landmark,
            "has_nav_landmark": self.has_nav_landmark,
            "has_footer_landmark": self.has_footer_landmark,
            "has_form": self.has_form,
            "list_items": self.list_items,
            "tables": self.tables,
            "paragraphs": self.paragraphs[:40],
            "paragraph_count": len(self.paragraphs),
            "word_count": len(words),
            "sentence_count": len(sentences),
            "avg_sentence_words": round(avg_sentence_words, 1),
            "flesch_reading_ease": round(flesch, 1),
            "text_sample": full_text[:4000],
            "full_text": full_text,
        }


def _clean_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def _estimate_syllables(word: str) -> int:
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return 0
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", w)
    w = re.sub(r"^y", "", w)
    groups = re.findall(r"[aeiouy]{1,2}", w)
    return max(1, len(groups))


def _origin(url: str) -> str:
    p = urlsplit(url)
    return f"{p.scheme.lower()}://{p.netloc.lower()}"


def _canonicalize_crawl_url(url: str) -> Optional[str]:
    try:
        norm = normalize_url(url)
    except AuditError:
        return None
    parts = urlsplit(norm)
    path = parts.path or "/"
    lower_path = path.lower()
    if any(lower_path.endswith(ext) for ext in _BINARY_EXTS):
        return None
    # Strip tracking query params to avoid crawl traps
    filtered_q = [
        (k, v) for k, v in parse_qsl(parts.query, keep_blank_values=False)
        if k.lower() not in _TRACKING_PARAMS
    ]
    # Guard against excessively deep / parameterized crawl traps
    if len(filtered_q) > 4 or len(path) > 260:
        return None
    query = urlencode(sorted(filtered_q))
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), path.rstrip("/") or "/", query, ""))


def content_hash(title: str, meta_description: str, jsonld_types: List[str], text: str) -> str:
    payload = f"{title.strip()}\n{meta_description.strip()}\n{','.join(sorted(jsonld_types))}\n{text[:8000]}"
    return hashlib.sha256(payload.encode("utf-8", errors="ignore")).hexdigest()[:16]


def fetch_robots_txt(origin_url: str, *, deadline: float) -> Dict[str, Any]:
    robots_url = urljoin(origin_url + "/", "robots.txt")
    info: Dict[str, Any] = {
        "url": robots_url,
        "status": None,
        "exists": False,
        "is_html_soft404": False,
        "raw": "",
        "sitemaps": [],
        "ai_search_crawlers": {},
        "ai_training_crawlers": {},
        "error": None,
    }
    try:
        res = guarded_fetch(robots_url, deadline=deadline)
        info["status"] = res.status
        ctype = (res.content_type or "").lower()
        body = res.text
        is_html = "text/html" in ctype or bool(re.search(r"<!doctype\s+html|<html\b", body[:400], re.I))
        if res.status == 200 and not is_html:
            info["exists"] = True
            info["raw"] = body[:20000]
            sitemaps = re.findall(r"(?im)^\s*sitemap:\s*(\S+)", body)
            info["sitemaps"] = list(dict.fromkeys(sitemaps))[:10]
            rp = robotparser.RobotFileParser()
            rp.parse(body.splitlines())
            for bot in url_audit.SEARCH_CRAWLERS:
                info["ai_search_crawlers"][bot] = rp.can_fetch(bot, origin_url + "/")
            for bot in url_audit.TRAINING_CRAWLERS:
                info["ai_training_crawlers"][bot] = rp.can_fetch(bot, origin_url + "/")
            info["googlebot_allowed"] = rp.can_fetch("Googlebot", origin_url + "/")
            info["bingbot_allowed"] = rp.can_fetch("bingbot", origin_url + "/")
        elif res.status == 200 and is_html:
            info["is_html_soft404"] = True
    except AuditError as exc:
        info["error"] = exc.message
    return info


def fetch_llms_txt(origin_url: str, *, deadline: float) -> Dict[str, Any]:
    url = urljoin(origin_url + "/", "llms.txt")
    info: Dict[str, Any] = {"url": url, "status": None, "exists": False, "is_html_soft404": False, "length": 0, "preview": ""}
    try:
        res = guarded_fetch(url, deadline=deadline)
        info["status"] = res.status
        ctype = (res.content_type or "").lower()
        body = res.text
        is_html = "text/html" in ctype or bool(re.search(r"<!doctype\s+html|<html\b", body[:400], re.I))
        if res.status == 200 and not is_html and len(body.strip()) > 0:
            info["exists"] = True
            info["length"] = len(body)
            info["preview"] = body[:1000]
        elif res.status == 200 and is_html:
            info["is_html_soft404"] = True
    except AuditError as exc:
        info["error"] = exc.message
    return info


def fetch_sitemaps(origin_url: str, robots_sitemaps: List[str], *, deadline: float, max_urls: int = 200) -> Dict[str, Any]:
    candidates = list(robots_sitemaps) if robots_sitemaps else []
    default_sm = urljoin(origin_url + "/", "sitemap.xml")
    if default_sm not in candidates:
        candidates.append(default_sm)

    result: Dict[str, Any] = {
        "found": False,
        "sitemaps_checked": [],
        "urls": [],
        "url_count": 0,
        "has_lastmod": False,
        "issues": [],
    }
    visited_sm: Set[str] = set()
    queue = deque(candidates[:5])
    base_origin = _origin(origin_url)

    while queue and len(visited_sm) < 5 and len(result["urls"]) < max_urls and time.monotonic() < deadline:
        sm_url = queue.popleft()
        if sm_url in visited_sm:
            continue
        visited_sm.add(sm_url)
        try:
            res = guarded_fetch(sm_url, deadline=deadline)
        except AuditError as exc:
            result["sitemaps_checked"].append({"url": sm_url, "status": None, "error": exc.message})
            continue
        result["sitemaps_checked"].append({"url": sm_url, "status": res.status, "bytes": len(res.text.encode("utf-8", errors="replace"))})
        if res.status != 200:
            continue
        text = res.text.strip()
        if not text.startswith("<") or "<html" in text[:300].lower():
            result["issues"].append(f"Sitemap {sm_url} returned non-XML/HTML content.")
            continue
        try:
            root = ET.fromstring(text)
        except ET.ParseError as exc:
            result["issues"].append(f"Malformed XML in {sm_url}: {exc}")
            continue
        result["found"] = True
        for elem in root.iter():
            tag = elem.tag.split("}")[-1].lower()
            if tag == "loc" and elem.text:
                loc = elem.text.strip()
                if loc.lower().endswith(".xml") and loc not in visited_sm and len(queue) < 5:
                    if _origin(loc) == base_origin:
                        queue.append(loc)
                elif _origin(loc) == base_origin:
                    if loc not in result["urls"] and len(result["urls"]) < max_urls:
                        result["urls"].append(loc)
                else:
                    if "Cross-origin URL found in sitemap" not in result["issues"]:
                        result["issues"].append("Cross-origin URL found in sitemap.")
            elif tag == "lastmod" and elem.text and elem.text.strip():
                result["has_lastmod"] = True

    result["url_count"] = len(result["urls"])
    return result


def parse_single_page(url: str, res: FetchResult) -> Dict[str, Any]:
    html = res.text
    facts = url_audit.html_to_markdown(html, base_url=res.url)
    inspector = PageInspector(res.url)
    inspector.feed(html)
    inspector.close()
    summary = inspector.summary()
    challenge = url_audit.detect_bot_challenge(
        res.status, html, summary.get("title") or facts.first_h1, facts.visible_words
    )
    summary["url"] = res.url
    summary["requested_url"] = url
    summary["status"] = res.status
    summary["content_type"] = res.content_type
    summary["response_bytes"] = len(html.encode("utf-8", errors="replace"))
    summary["is_https"] = res.url.lower().startswith("https://")
    summary["is_bot_challenge"] = challenge
    summary["challenge_reason"] = "bot_challenge_detected" if challenge else None
    summary["markdown"] = facts.markdown
    summary["content_hash"] = content_hash(
        summary["title"], summary["meta_description"], summary["jsonld_types"], summary["full_text"]
    )
    return summary


def crawl_website(
    start_url: str,
    *,
    max_pages: int = 1,
    max_depth: int = 2,
    check_broken_links: bool = False,
    timeout_s: float = 45.0,
) -> Dict[str, Any]:
    """Safely crawl a public website starting at ``start_url``."""
    t0 = time.monotonic()
    deadline = t0 + max(10.0, min(timeout_s, 120.0))
    normalized = normalize_url(start_url)
    origin = _origin(normalized)

    max_pages = max(1, min(max_pages, 50))
    pages: List[Dict[str, Any]] = []
    visited: Set[str] = set()
    errors: List[Dict[str, str]] = []

    # Fetch robots.txt, llms.txt, and sitemap.xml once per origin
    robots = fetch_robots_txt(origin, deadline=min(deadline, t0 + 15.0))
    llms = fetch_llms_txt(origin, deadline=min(deadline, t0 + 20.0))
    sitemap = fetch_sitemaps(origin, robots.get("sitemaps", []), deadline=min(deadline, t0 + 25.0))

    # Build BFS queue seeded with start_url and sitemap URLs
    queue: deque[Tuple[str, int]] = deque([(normalized, 0)])
    queued: Set[str] = {_canonicalize_crawl_url(normalized) or normalized}

    if max_pages > 1:
        for sm_url in sitemap.get("urls", [])[:max_pages * 2]:
            canon = _canonicalize_crawl_url(sm_url)
            if canon and canon not in queued:
                queued.add(canon)
                queue.append((canon, 1))

    rp = robotparser.RobotFileParser()
    if robots.get("exists") and robots.get("raw"):
        rp.parse(robots["raw"].splitlines())
    else:
        rp.allow_all = True

    while queue and len(pages) < max_pages and time.monotonic() < deadline:
        target, depth = queue.popleft()
        canon = _canonicalize_crawl_url(target) or target
        if canon in visited:
            continue
        visited.add(canon)

        # Respect robots.txt for additional crawled pages (always inspect requested entry page)
        if depth > 0 and robots.get("exists") and not rp.can_fetch(url_audit.USER_AGENT, target):
            errors.append({"url": target, "error": "blocked_by_robots_txt"})
            continue

        fetch_start = time.monotonic()
        try:
            res = guarded_fetch(target, deadline=deadline)
        except AuditError as exc:
            errors.append({"url": target, "error": exc.code, "message": exc.message})
            if len(pages) == 0 and depth == 0:
                raise
            continue
        latency_ms = int((time.monotonic() - fetch_start) * 1000)

        # Only parse HTML documents
        ctype = (res.content_type or "").lower()
        if "html" not in ctype and not res.text[:200].lstrip().startswith("<"):
            errors.append({"url": target, "error": "non_html_content", "message": ctype})
            continue

        parsed = parse_single_page(target, res)
        parsed["depth"] = depth
        parsed["response_time_ms"] = latency_ms
        pages.append(parsed)

        if max_pages > 1 and depth < max_depth:
            for link in parsed.get("internal_links", []):
                lurl = _canonicalize_crawl_url(link["url"])
                if lurl and lurl not in visited and lurl not in queued:
                    queued.add(lurl)
                    queue.append((lurl, depth + 1))

    # Optional bounded broken link check (internal sample + up to 5 external)
    broken_links: List[Dict[str, Any]] = []
    if check_broken_links and pages and time.monotonic() + 4.0 < deadline:
        link_targets: List[Tuple[str, str]] = []
        seen_l: Set[str] = set()
        for p in pages:
            for l in p.get("internal_links", [])[:10]:
                if l["url"] not in seen_l and l["url"] not in visited:
                    seen_l.add(l["url"])
                    link_targets.append((l["url"], "internal"))
            for l in p.get("external_links", [])[:3]:
                if l["url"] not in seen_l:
                    seen_l.add(l["url"])
                    link_targets.append((l["url"], "external"))
        for lurl, kind in link_targets[:12]:
            if time.monotonic() >= deadline - 1.0:
                break
            try:
                lr = guarded_fetch(lurl, deadline=min(deadline, time.monotonic() + 4.0))
                if lr.status >= 400:
                    broken_links.append({"url": lurl, "type": kind, "status": lr.status, "state": "broken"})
            except BlockedTarget:
                broken_links.append({"url": lurl, "type": kind, "status": None, "state": "blocked"})
            except AuditError as exc:
                broken_links.append({"url": lurl, "type": kind, "status": None, "state": "inconclusive", "error": exc.message})

    # Detect duplicate titles & descriptions across crawled pages
    title_map: Dict[str, List[str]] = {}
    desc_map: Dict[str, List[str]] = {}
    for p in pages:
        t = p.get("title", "").strip().lower()
        d = p.get("meta_description", "").strip().lower()
        if t:
            title_map.setdefault(t, []).append(p["url"])
        if d:
            desc_map.setdefault(d, []).append(p["url"])

    duplicate_titles = {k: v for k, v in title_map.items() if len(v) > 1}
    duplicate_descriptions = {k: v for k, v in desc_map.items() if len(v) > 1}

    return {
        "origin": origin,
        "start_url": normalized,
        "pages_crawled": len(pages),
        "pages": pages,
        "robots": robots,
        "llms_txt": llms,
        "sitemap": sitemap,
        "broken_links": broken_links,
        "duplicate_titles": duplicate_titles,
        "duplicate_descriptions": duplicate_descriptions,
        "errors": errors,
        "duration_ms": int((time.monotonic() - t0) * 1000),
    }
