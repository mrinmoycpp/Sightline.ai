"""Generative Engine Optimization (GEO) Engine built on eGEOagents v2.5.4 Analyzer + AI Crawlability."""
from __future__ import annotations

import re
from typing import Any, Dict, List

from egeo import url_audit
from egeo.agents import GEO_FEATURES, Analyzer


def evaluate_geo(crawl: Dict[str, Any]) -> Dict[str, Any]:
    """Evaluate GEO readiness combining:
    1. Observed AI crawler policy (search vs training bots) & llms.txt (not weighted heavily as optional)
    2. Observed E-E-A-T, attribution, freshness, and entity consistency signals
    3. Offline E-GEO v2.5.4 10-feature Analyzer breakdown (explicitly labeled heuristic, no raw sum exposed as rank prediction)
    """
    pages = crawl.get("pages", [])
    if not pages:
        return {"score": None, "method": "heuristic", "status": "unverifiable", "egeo_features": [], "checks": [], "veto_flags": []}

    primary = pages[0]
    if primary.get("is_bot_challenge"):
        return {
            "score": None,
            "method": "heuristic",
            "status": "unverifiable",
            "note": "Bot challenge encountered; GEO signals omitted rather than scored on challenge HTML.",
            "egeo_features": [],
            "checks": [],
            "veto_flags": [{"code": "bot_challenge", "message": "Target returned a bot verification challenge."}],
        }

    robots = crawl.get("robots", {})
    llms = crawl.get("llms_txt", {})
    markdown = primary.get("markdown", "")
    full_text = primary.get("full_text", "")
    lower = full_text.lower()

    # Run genuine MIT eGEOagents v2.5.4 offline Analyzer (NOTE: we NEVER expose Analyzer.total_score as a rank prediction!)
    analyzer = Analyzer()
    analysis = analyzer.analyze(markdown or full_text, title=primary.get("title") or "Untitled")
    egeo_features: List[Dict[str, Any]] = [
        {
            "feature": feat,
            "score": analysis.scores[feat],
            "max": 10,
            "status": "strong" if analysis.scores[feat] >= 7 else ("ok" if analysis.scores[feat] >= 5 else "weak"),
            "provenance": "heuristic",
        }
        for feat in GEO_FEATURES
    ]

    # AI crawler access matrix (observed)
    search_policy = robots.get("ai_search_crawlers", {})
    training_policy = robots.get("ai_training_crawlers", {})
    blocked_search_bots = [bot for bot, allowed in search_policy.items() if allowed is False]
    blocked_training_bots = [bot for bot, allowed in training_policy.items() if allowed is False]

    ai_crawl_status = "pass"
    if robots.get("is_html_soft404"):
        ai_crawl_status = "unverifiable"
    elif blocked_search_bots:
        ai_crawl_status = "fail"
    elif not robots.get("exists"):
        ai_crawl_status = "partial"

    # Observed E-E-A-T, attribution, freshness & entity consistency
    ext_links = primary.get("external_link_count", 0)
    numbers_count = len(re.findall(r"\b\d+(?:[.,]\d+)?%?\b", full_text))
    has_org_schema = any(t.lower() in ("organization", "localbusiness", "corporation", "person") for t in primary.get("jsonld_types", []))
    has_author = bool(primary.get("has_author_signal"))
    has_date = bool(primary.get("has_date_signal"))
    has_trust_links = any(
        any(w in (l.get("text", "") + " " + l.get("url", "")).lower() for w in ("about", "contact", "privacy", "terms", "pricing", "security"))
        for l in primary.get("internal_links", [])
    )

    # 7 genuine eGEOagents v2.5.4 deterministic checks (pass/fail/unverifiable)
    checks: List[Dict[str, Any]] = [
        {
            "id": "ai_crawler_access",
            "label": "AI Search Crawler Access",
            "status": ai_crawl_status,
            "evidence": (
                f"Blocked search bots: {', '.join(blocked_search_bots)}" if blocked_search_bots
                else (f"All AI search crawlers allowed. Blocked training bots: {', '.join(blocked_training_bots) or 'none'}" if robots.get("exists") else "No robots.txt (default allow)")
            ),
            "fix": f"Allow {', '.join(blocked_search_bots)} in /robots.txt so AI search engines can cite your pages." if blocked_search_bots else None,
            "provenance": "observed",
        },
        {
            "id": "llms_txt",
            "label": "llms.txt (optional)",
            "status": "pass" if llms.get("exists") else "partial",
            "evidence": f"Found ({llms.get('length', 0)} bytes)" if llms.get("exists") else ("HTML soft-404 returned" if llms.get("is_html_soft404") else "Not found (optional convention)"),
            "fix": "Publish a concise /llms.txt summarizing your brand, key docs, and canonical pages." if not llms.get("exists") else None,
            "provenance": "observed",
        },
        {
            "id": "json_ld",
            "label": "Structured Data (JSON-LD)",
            "status": "fail" if primary.get("jsonld_errors", 0) > 0 or not primary.get("jsonld_types") else "pass",
            "evidence": f"Types: {', '.join(primary.get('jsonld_types', []))}" if primary.get("jsonld_types") else "No JSON-LD found",
            "fix": "Add valid JSON-LD entity markup (Organization, Product/Service, Article, or LocalBusiness)." if not primary.get("jsonld_types") else None,
            "provenance": "observed",
        },
        {
            "id": "title",
            "label": "Descriptive <title>",
            "status": "pass" if primary.get("title") else "fail",
            "evidence": primary.get("title") or "Missing",
            "fix": "Add a clear, specific <title>." if not primary.get("title") else None,
            "provenance": "observed",
        },
        {
            "id": "meta_description",
            "label": "Meta description",
            "status": "pass" if primary.get("meta_description") else "fail",
            "evidence": (primary.get("meta_description") or "Missing")[:160],
            "fix": "Add a factual 120–160 character meta description." if not primary.get("meta_description") else None,
            "provenance": "observed",
        },
        {
            "id": "single_h1",
            "label": "Single H1 heading",
            "status": "pass" if len(primary.get("h1_list", [])) == 1 else "fail",
            "evidence": f"{len(primary.get('h1_list', []))} H1 tag(s)",
            "fix": "Use exactly one H1 heading describing the main topic." if len(primary.get("h1_list", [])) != 1 else None,
            "provenance": "observed",
        },
        {
            "id": "visible_text",
            "label": "Visible text without JS",
            "status": "pass" if primary.get("word_count", 0) >= url_audit.MIN_VISIBLE_WORDS else "fail",
            "evidence": f"{primary.get('word_count', 0)} words (minimum {url_audit.MIN_VISIBLE_WORDS})",
            "fix": "Render core content server-side so non-JS AI crawlers can read it." if primary.get("word_count", 0) < url_audit.MIN_VISIBLE_WORDS else None,
            "provenance": "observed",
        },
    ]

    # 4-pillar GEO Readiness rubric (transparent & heuristic — inspired by notfair-plugin)
    evidence_density = min(100, (30 if numbers_count >= 5 else numbers_count * 6) + (25 if ext_links >= 2 else ext_links * 10) + (25 if primary.get("word_count", 0) >= 400 else int(primary.get("word_count", 0) / 16)) + (20 if analysis.scores["factual"] >= 7 else analysis.scores["factual"] * 2))
    structure_pos = min(100, (25 if primary.get("word_count", 0) >= 150 else 0) + (25 if len(primary.get("headings", [])) >= 3 else len(primary.get("headings", [])) * 8) + (25 if primary.get("list_items", 0) >= 3 else primary.get("list_items", 0) * 6) + (25 if analysis.scores["scannable"] >= 7 else analysis.scores["scannable"] * 2))
    authority_signals = min(100, (25 if has_author else 0) + (20 if has_date else 0) + (25 if has_org_schema else 0) + (15 if has_trust_links else 0) + (15 if analysis.scores["authority"] >= 6 else analysis.scores["authority"] * 2))
    ai_crawlability = 100 if ai_crawl_status == "pass" else (70 if ai_crawl_status == "partial" else (50 if ai_crawl_status == "unverifiable" else 20))
    if primary.get("word_count", 0) < url_audit.MIN_VISIBLE_WORDS:
        ai_crawlability = max(10, ai_crawlability - 30)

    overall = round(evidence_density * 0.35 + structure_pos * 0.25 + authority_signals * 0.25 + ai_crawlability * 0.15)

    # Veto rules (cap readiness score at 60 when critical blocker is observed)
    veto_flags: List[Dict[str, str]] = []
    if blocked_search_bots:
        veto_flags.append({
            "code": "search_crawler_blocked",
            "message": f"AI search crawler(s) blocked in robots.txt: {', '.join(blocked_search_bots)}. Score capped at 60.",
        })
    if "noindex" in primary.get("meta_robots", ""):
        veto_flags.append({
            "code": "noindex_active",
            "message": "Page has noindex directive active. Score capped at 60.",
        })
    if veto_flags:
        overall = min(overall, 60)

    return {
        "score": overall,
        "method": "heuristic",
        "status": "complete",
        "note": (
            "Readiness rubric combining observed AI crawlability/E-E-A-T signals with E-GEO v2.5.4 "
            "offline heuristic signals (Evidence Density 35%, Structure 25%, Authority 25%, AI Crawlability 15%). "
            "This does NOT measure actual AI search citations — configure external collector providers for live observations."
        ),
        "features_note": url_audit.FEATURES_NOTE,
        "categories": {
            "evidence_density": evidence_density,
            "structure": structure_pos,
            "authority_signals": authority_signals,
            "ai_crawlability": ai_crawlability,
        },
        "egeo_features": egeo_features,
        "gaps": analysis.gaps,
        "strengths": analysis.strengths,
        "priority_actions": analysis.priority_actions,
        "checks": checks,
        "crawler_policy": {
            "search_crawlers": search_policy,
            "training_crawlers": training_policy,
            "blocked_search_crawlers": blocked_search_bots,
            "blocked_training_crawlers": blocked_training_bots,
        },
        "llms_txt": {"exists": llms.get("exists", False), "status": llms.get("status"), "length": llms.get("length", 0)},
        "signals": {
            "has_author_signal": has_author,
            "has_date_signal": has_date,
            "published_date": primary.get("published_date"),
            "modified_date": primary.get("modified_date"),
            "has_org_schema": has_org_schema,
            "has_trust_links": has_trust_links,
            "external_citations_count": ext_links,
            "numeric_facts_count": numbers_count,
        },
        "veto_flags": veto_flags,
        "ai_citations_observed": False,
        "ai_citations_note": "No live AI citation collector data attached to this audit. Run the AI Overview Collector with a GoAnyAPI key for observed citation checks.",
    }
