"""Competitor intelligence built exclusively on observed crawl data.

No traffic estimates, search rankings, or citation claims are fabricated. Subtopic
coverage is a deterministic keyword-overlap heuristic and is labeled as such.
"""
from __future__ import annotations

import re
from collections import Counter
from typing import Any, Dict, List

from sightline import aeo_engine, crawler, geo_engine, seo_engine

_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "your", "you", "are", "our",
    "was", "were", "have", "has", "had", "not", "but", "can", "will", "into", "about",
    "more", "all", "use", "using", "how", "what", "why", "when", "where", "which",
    "who", "their", "them", "then", "than", "also", "some", "such", "only", "over",
    "under", "after", "before", "between", "each", "other", "very", "just", "most",
    "does", "did", "done", "been", "being", "here", "there", "through", "while",
}


def _terms(text: str, limit: int = 40) -> List[str]:
    words = re.findall(r"[a-z][a-z0-9-]{2,}", (text or "").lower())
    counts = Counter(w for w in words if w not in _STOPWORDS)
    return [w for w, _ in counts.most_common(limit)]


def _profile(url: str, max_pages: int) -> Dict[str, Any]:
    crawl = crawler.crawl_website(url, max_pages=max_pages, max_depth=1)
    return {
        "url": url,
        "origin": crawl["origin"],
        "pages_crawled": crawl["pages_crawled"],
        "crawl_errors": crawl["errors"],
        "seo": seo_engine.evaluate_seo(crawl),
        "aeo": aeo_engine.evaluate_aeo(crawl),
        "geo": geo_engine.evaluate_geo(crawl),
        "primary": {
            k: crawl["pages"][0].get(k)
            for k in (
                "url", "title", "meta_description", "word_count", "headings",
                "jsonld_types", "canonical", "is_https", "has_author_signal",
                "published_date", "modified_date", "internal_links", "external_links",
            )
        } if crawl["pages"] else {},
        "terms": _terms(" ".join(
            p.get("title", "") + " " + " ".join(h.get("text", "") for h in p.get("headings", [])) + " " + p.get("full_text", "")
            for p in crawl["pages"]
        )),
        "question_headings": [
            h["text"] for p in crawl["pages"] for h in p.get("headings", [])
            if h.get("text", "").strip().endswith("?")
        ],
    }


def compare_domains(target_url: str, competitor_urls: List[str], *, max_pages: int = 2) -> Dict[str, Any]:
    """Crawl target and competitors and produce a provenance-labeled comparison."""
    if not competitor_urls:
        raise ValueError("At least one competitor URL is required.")
    if len(competitor_urls) > 10:
        raise ValueError("At most 10 competitor URLs per comparison.")

    profiles = [_profile(target_url, max_pages)] + [_profile(u, max_pages) for u in competitor_urls]
    own, comps = profiles[0], profiles[1:]

    # Subtopic matrix: union of top terms across all profiled domains
    all_terms: List[str] = []
    for p in profiles:
        for t in p["terms"]:
            if t not in all_terms:
                all_terms.append(t)
    matrix = []
    own_set = set(own["terms"])
    for term in all_terms[:50]:
        row = {
            "term": term,
            "coverage": [{"url": p["primary"].get("url") or p["url"], "present": term in set(p["terms"])} for p in profiles],
            "gap_for_target": term not in own_set,
        }
        matrix.append(row)

    # Technical comparison table (observed values only)
    technical = []
    for label, key, fmt in [
        ("HTTPS", "is_https", lambda v: "Yes" if v else "No"),
        ("Canonical declared", "canonical", lambda v: "Yes" if v else "No"),
        ("Title length", "title", lambda v: len(v or "")),
        ("Meta description length", "meta_description", lambda v: len(v or "")),
        ("Word count (entry)", "word_count", lambda v: v or 0),
        ("JSON-LD types", "jsonld_types", lambda v: ", ".join(v or []) or "None"),
        ("Author signal", "has_author_signal", lambda v: "Yes" if v else "No"),
        ("Published date", "published_date", lambda v: v or "None"),
    ]:
        technical.append({
            "metric": label,
            "values": [{"url": p["primary"].get("url") or p["url"], "value": fmt(p["primary"].get(key))} for p in profiles],
        })

    # Question opportunities: questions found on competitors but not the target
    own_questions = {q.lower().strip() for q in own["question_headings"]}
    question_gaps = []
    seen = set()
    for c in comps:
        for q in c["question_headings"]:
            ql = q.lower().strip()
            if ql not in own_questions and ql not in seen:
                seen.add(ql)
                question_gaps.append({"question": q, "observed_on": c["primary"].get("url") or c["url"]})

    return {
        "method": "observed_crawl + heuristic_subtopic_overlap",
        "note": (
            "Scores and technical values come from SSRF-guarded crawls of the submitted URLs. "
            "Subtopic coverage uses deterministic term overlap and is a heuristic, not a ranking or traffic estimate."
        ),
        "domains": [
            {
                "role": "target" if i == 0 else "competitor",
                "url": p["url"],
                "final_url": p["primary"].get("url"),
                "pages_crawled": p["pages_crawled"],
                "crawl_errors": p["crawl_errors"],
                "scores": {
                    "seo": p["seo"].get("score"),
                    "aeo": p["aeo"].get("score"),
                    "geo": p["geo"].get("score"),
                },
                "provenance": {"seo": p["seo"].get("method"), "aeo": p["aeo"].get("method"), "geo": p["geo"].get("method")},
                "top_findings": p["seo"].get("findings", [])[:5],
                "jsonld_types": p["primary"].get("jsonld_types") or [],
            }
            for i, p in enumerate(profiles)
        ],
        "subtopic_matrix": matrix,
        "technical_comparison": technical,
        "question_opportunities": question_gaps[:30],
        "content_gap_terms": [r["term"] for r in matrix if r["gap_for_target"]][:20],
        "created_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
    }
