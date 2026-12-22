"""Technical & On-Page SEO Audit Engine with transparent scoring and provenance."""
from __future__ import annotations

from typing import Any, Dict, List


def _finding(
    code: str,
    category: str,
    severity: str,  # critical | high | medium | low | info
    title: str,
    description: str,
    recommendation: str,
    impact: int,
    effort: int,
    url: str = "",
    evidence: str = "",
    provenance: str = "observed",
) -> Dict[str, Any]:
    return {
        "code": code,
        "category": category,
        "severity": severity,
        "title": title,
        "description": description,
        "recommendation": recommendation,
        "impact": impact,  # 1..5
        "effort": effort,  # 1..5 (lower = easier)
        "priority_score": round(impact * 20 - effort * 5 + ({"critical": 40, "high": 25, "medium": 10, "low": 0, "info": -10}.get(severity, 0)), 1),
        "url": url,
        "evidence": evidence[:400],
        "provenance": provenance,
    }


def evaluate_seo(crawl: Dict[str, Any]) -> Dict[str, Any]:
    """Compute transparent SEO checks, findings, and score (0-100) from real crawled data."""
    pages = crawl.get("pages", [])
    if not pages:
        return {
            "score": None,
            "method": "observed",
            "status": "unverifiable",
            "note": "No HTML pages could be crawled.",
            "categories": {},
            "findings": [],
            "checks": [],
        }

    primary = pages[0]
    is_challenge = primary.get("is_bot_challenge", False)
    robots = crawl.get("robots", {})
    sitemap = crawl.get("sitemap", {})
    broken_links = crawl.get("broken_links", [])
    dup_titles = crawl.get("duplicate_titles", {})
    dup_descs = crawl.get("duplicate_descriptions", {})

    findings: List[Dict[str, Any]] = []
    checks: List[Dict[str, Any]] = []

    if is_challenge:
        return {
            "score": None,
            "method": "observed",
            "status": "unverifiable",
            "note": "Site returned a bot-verification challenge page; SEO metrics omitted rather than scored on challenge HTML.",
            "categories": {},
            "findings": [_finding(
                "bot_challenge", "technical", "high",
                "Bot verification challenge encountered",
                "The target returned a bot-challenge screen instead of page content.",
                "Allowlist the crawler or inspect HTML directly after exporting it.",
                4, 3, primary.get("url", ""), f"HTTP {primary.get('status')}",
            )],
            "checks": [{"id": "crawlable_content", "label": "Crawlable HTML", "status": "unverifiable", "evidence": f"Challenge HTTP {primary.get('status')}"}],
        }

    # Sub-scores (0..100 each)
    technical_pts = 100
    onpage_pts = 100
    content_pts = 100
    media_links_pts = 100
    structured_pts = 100

    # --- Technical checks (origin-level) ---
    https_pages = sum(1 for p in pages if p.get("is_https"))
    if https_pages == len(pages):
        checks.append({"id": "https", "label": "HTTPS enabled", "status": "pass", "evidence": f"{https_pages}/{len(pages)} pages on HTTPS"})
    else:
        technical_pts -= 25
        checks.append({"id": "https", "label": "HTTPS enabled", "status": "fail", "evidence": f"{https_pages}/{len(pages)} pages on HTTPS"})
        findings.append(_finding(
            "non_https", "technical", "critical",
            "Pages served without HTTPS",
            f"{len(pages) - https_pages} crawled page(s) did not resolve over HTTPS.",
            "Redirect all HTTP traffic to HTTPS with a 301 redirect and update canonical tags.",
            5, 2, primary["url"],
        ))

    if robots.get("exists"):
        checks.append({"id": "robots_txt", "label": "robots.txt", "status": "pass", "evidence": "Valid non-HTML robots.txt found"})
    elif robots.get("is_html_soft404"):
        technical_pts -= 12
        checks.append({"id": "robots_txt", "label": "robots.txt", "status": "fail", "evidence": "robots.txt returned HTML soft-404"})
        findings.append(_finding(
            "robots_soft404", "technical", "medium",
            "robots.txt returns HTML instead of plain text",
            "The server responded with HTTP 200 HTML for /robots.txt, confusing crawlers.",
            "Serve a valid text/plain robots.txt file or return HTTP 404 if intentionally absent.",
            3, 1, robots.get("url", ""),
        ))
    else:
        technical_pts -= 10
        checks.append({"id": "robots_txt", "label": "robots.txt", "status": "partial", "evidence": f"Status {robots.get('status')}"})
        findings.append(_finding(
            "robots_missing", "technical", "low",
            "robots.txt not found",
            "No valid /robots.txt file was discovered.",
            "Publish a concise robots.txt pointing to sitemap.xml and documenting crawl policy.",
            2, 1, robots.get("url", ""),
        ))

    if sitemap.get("found"):
        checks.append({"id": "sitemap", "label": "XML Sitemap", "status": "pass", "evidence": f"{sitemap.get('url_count', 0)} URLs discovered"})
        if not sitemap.get("has_lastmod"):
            technical_pts -= 5
            findings.append(_finding(
                "sitemap_no_lastmod", "technical", "low",
                "Sitemap entries lack <lastmod> dates",
                "Adding accurate W3C <lastmod> timestamps helps crawlers prioritize refreshed pages.",
                "Populate <lastmod> dynamically from real page modification timestamps.",
                2, 2, primary["url"],
            ))
    else:
        technical_pts -= 15
        checks.append({"id": "sitemap", "label": "XML Sitemap", "status": "fail", "evidence": "No valid XML sitemap discovered"})
        findings.append(_finding(
            "sitemap_missing", "technical", "high",
            "XML sitemap missing or invalid",
            "Crawlers rely on sitemap.xml to discover canonical pages efficiently.",
            "Generate a valid sitemap.xml listing canonical 200-status URLs and reference it in robots.txt.",
            4, 2, primary["url"],
        ))
    for sm_issue in sitemap.get("issues", []):
        technical_pts -= 6
        findings.append(_finding("sitemap_issue", "technical", "medium", "Sitemap validation issue", sm_issue, "Correct malformed or cross-origin sitemap entries.", 3, 2))

    # --- Per-page SEO checks ---
    missing_titles = 0
    bad_title_len = 0
    missing_descs = 0
    bad_desc_len = 0
    missing_h1 = 0
    multi_h1 = 0
    missing_canonical = 0
    noindex_pages = 0
    missing_viewport = 0
    missing_lang = 0
    thin_pages = 0
    missing_og = 0
    total_imgs = 0
    imgs_no_alt = 0
    pages_with_jsonld = 0
    jsonld_err_count = 0

    for p in pages:
        u = p["url"]
        if not p.get("title"):
            missing_titles += 1
            findings.append(_finding("title_missing", "onpage", "critical", "Missing <title> tag", f"{u} has no title tag.", "Add a unique, descriptive 30–60 character <title>.", 5, 1, u))
        elif p["title_length"] < 20 or p["title_length"] > 65:
            bad_title_len += 1
            findings.append(_finding("title_length", "onpage", "low", "Title length outside optimal range", f"Title is {p['title_length']} chars (recommended 30–60).", "Adjust title to clearly state the page value in 30–60 characters.", 2, 1, u, p["title"]))

        if not p.get("meta_description"):
            missing_descs += 1
            findings.append(_finding("meta_desc_missing", "onpage", "high", "Missing meta description", f"{u} has no meta description.", "Write a clear 120–160 character summary matching search intent.", 4, 1, u))
        elif p["meta_description_length"] < 70 or p["meta_description_length"] > 170:
            bad_desc_len += 1
            findings.append(_finding("meta_desc_length", "onpage", "low", "Meta description length suboptimal", f"Length is {p['meta_description_length']} chars (target 120–160).", "Tighten or expand description to avoid truncation.", 2, 1, u, p["meta_description"][:180]))

        h1s = p.get("h1_list", [])
        if len(h1s) == 0:
            missing_h1 += 1
            findings.append(_finding("h1_missing", "onpage", "high", "Missing H1 heading", f"{u} has no <h1> heading.", "Add a single clear H1 summarizing the page's primary topic.", 4, 1, u))
        elif len(h1s) > 1:
            multi_h1 += 1
            findings.append(_finding("h1_multiple", "onpage", "medium", "Multiple H1 headings", f"{u} contains {len(h1s)} <h1> tags.", "Keep one primary H1 and demote secondary section titles to H2.", 3, 1, u, "; ".join(h1s[:3])))

        if not p.get("canonical"):
            missing_canonical += 1
            findings.append(_finding("canonical_missing", "technical", "medium", "Missing canonical tag", f"{u} lacks a <link rel='canonical'> element.", "Add a self-referencing canonical URL to consolidate ranking signals.", 3, 1, u))

        if "noindex" in p.get("meta_robots", ""):
            noindex_pages += 1
            findings.append(_finding("noindex_detected", "technical", "critical", "Page marked noindex", f"{u} contains meta robots='{p['meta_robots']}'.", "Confirm whether this page should be excluded from search index; remove noindex if it should rank.", 5, 1, u, p["meta_robots"]))

        if not p.get("viewport"):
            missing_viewport += 1
            findings.append(_finding("viewport_missing", "technical", "high", "Missing mobile viewport tag", f"{u} lacks a meta viewport tag.", "Add <meta name='viewport' content='width=device-width, initial-scale=1'>.", 4, 1, u))

        if not p.get("lang"):
            missing_lang += 1
            findings.append(_finding("html_lang_missing", "technical", "low", "Missing HTML lang attribute", f"{u} omits lang on <html>.", "Set lang='en' (or appropriate BCP-47 locale) on <html>.", 1, 1, u))

        if p.get("word_count", 0) < 250:
            thin_pages += 1
            findings.append(_finding("thin_content", "content", "high" if p.get("word_count", 0) < 120 else "medium", "Low visible word count", f"{u} has {p.get('word_count', 0)} visible words without JavaScript.", "Expand with concrete answers, verifiable facts, and scannable sections (target 300+ words on key pages).", 4, 3, u))

        if not p.get("open_graph", {}).get("og:title") or not p.get("open_graph", {}).get("og:description"):
            missing_og += 1
            findings.append(_finding("open_graph_incomplete", "onpage", "low", "Incomplete Open Graph metadata", f"{u} is missing og:title or og:description.", "Add og:title, og:description, og:image, and og:url for social & AI previews.", 2, 1, u))

        total_imgs += p.get("image_count", 0)
        imgs_no_alt += p.get("images_missing_alt", 0)

        if p.get("jsonld_types"):
            pages_with_jsonld += 1
        jsonld_err_count += p.get("jsonld_errors", 0)

    n = len(pages)
    onpage_pts -= int((missing_titles / n) * 35 + (bad_title_len / n) * 8 + (missing_descs / n) * 22 + (bad_desc_len / n) * 6 + (missing_h1 / n) * 18 + (multi_h1 / n) * 8 + (missing_og / n) * 8)
    technical_pts -= int((missing_canonical / n) * 15 + (noindex_pages / n) * 35 + (missing_viewport / n) * 20 + (missing_lang / n) * 5)
    content_pts -= int((thin_pages / n) * 35)
    if primary.get("flesch_reading_ease", 60) < 35:
        content_pts -= 10
        findings.append(_finding("low_readability", "content", "medium", "Difficult reading level", f"Flesch reading ease estimated at {primary.get('flesch_reading_ease')}.", "Shorten sentences and use plain, direct phrasing.", 2, 2, primary["url"]))

    if dup_titles:
        onpage_pts -= min(18, len(dup_titles) * 6)
        for title_val, urls in list(dup_titles.items())[:3]:
            findings.append(_finding("duplicate_title", "onpage", "medium", "Duplicate page titles", f"{len(urls)} pages share title '{title_val[:60]}'.", "Give every canonical page a distinct title targeting its primary intent.", 3, 2, urls[0], ", ".join(urls[:3])))
    if dup_descs:
        onpage_pts -= min(12, len(dup_descs) * 4)
        for desc_val, urls in list(dup_descs.items())[:3]:
            findings.append(_finding("duplicate_meta_desc", "onpage", "low", "Duplicate meta descriptions", f"{len(urls)} pages share the same description.", "Write tailored summaries for each page.", 2, 2, urls[0], ", ".join(urls[:3])))

    if total_imgs > 0 and imgs_no_alt > 0:
        ratio = imgs_no_alt / total_imgs
        media_links_pts -= int(ratio * 45)
        findings.append(_finding("images_missing_alt", "media", "medium" if ratio > 0.3 else "low", "Images missing alt text", f"{imgs_no_alt} of {total_imgs} images lack descriptive alt attributes.", "Add concise, factual alt text to informative images (empty alt='' for decorative ones).", 2, 2, primary["url"]))

    confirmed_broken = [b for b in broken_links if b.get("state") == "broken"]
    if confirmed_broken:
        media_links_pts -= min(40, len(confirmed_broken) * 12)
        for b in confirmed_broken[:5]:
            findings.append(_finding("broken_link", "links", "high", f"Broken {b['type']} link (HTTP {b['status']})", f"Link target returned HTTP {b['status']}.", "Update the href to a live destination or remove the dead link.", 4, 1, b["url"]))

    if primary.get("internal_link_count", 0) == 0:
        media_links_pts -= 20
        findings.append(_finding("no_internal_links", "links", "medium", "No internal links detected", "The primary page links to no other same-origin pages.", "Link related core pages using descriptive anchor text.", 3, 2, primary["url"]))

    if pages_with_jsonld == 0:
        structured_pts -= 70
        findings.append(_finding("jsonld_missing", "structured_data", "high", "No JSON-LD structured data detected", "Structured data helps search engines and AI systems identify your organization, products, and articles.", "Add Organization/WebSite and page-appropriate schema (Article, Product, Service, LocalBusiness).", 4, 2, primary["url"]))
    elif pages_with_jsonld < n:
        structured_pts -= int(((n - pages_with_jsonld) / n) * 40)
    if jsonld_err_count > 0:
        structured_pts -= 30
        findings.append(_finding("jsonld_invalid", "structured_data", "high", "Malformed JSON-LD script block", f"{jsonld_err_count} JSON-LD block(s) failed JSON parsing.", "Fix trailing commas, escaping, or syntax errors and re-validate.", 4, 1, primary["url"]))

    # Clamp sub-scores
    cats = {
        "technical": max(0, min(100, technical_pts)),
        "onpage": max(0, min(100, onpage_pts)),
        "content": max(0, min(100, content_pts)),
        "media_links": max(0, min(100, media_links_pts)),
        "structured_data": max(0, min(100, structured_pts)),
    }
    overall = round(
        cats["technical"] * 0.28
        + cats["onpage"] * 0.24
        + cats["content"] * 0.20
        + cats["media_links"] * 0.14
        + cats["structured_data"] * 0.14
    )

    checks.extend([
        {"id": "title", "label": "Title tag", "status": "pass" if missing_titles == 0 and bad_title_len == 0 else ("fail" if missing_titles > 0 else "partial"), "evidence": f"{n - missing_titles}/{n} present"},
        {"id": "meta_description", "label": "Meta description", "status": "pass" if missing_descs == 0 and bad_desc_len == 0 else ("fail" if missing_descs > 0 else "partial"), "evidence": f"{n - missing_descs}/{n} present"},
        {"id": "single_h1", "label": "Single H1", "status": "pass" if missing_h1 == 0 and multi_h1 == 0 else "fail", "evidence": f"{len(primary.get('h1_list', []))} H1 on entry page"},
        {"id": "canonical", "label": "Canonical tag", "status": "pass" if missing_canonical == 0 else "partial", "evidence": f"{n - missing_canonical}/{n} pages declare canonical"},
        {"id": "viewport", "label": "Mobile viewport", "status": "pass" if missing_viewport == 0 else "fail", "evidence": f"{n - missing_viewport}/{n} pages include viewport meta"},
        {"id": "json_ld", "label": "Structured data (JSON-LD)", "status": "pass" if pages_with_jsonld > 0 and jsonld_err_count == 0 else ("fail" if jsonld_err_count > 0 or pages_with_jsonld == 0 else "partial"), "evidence": f"{pages_with_jsonld}/{n} pages ({', '.join(primary.get('jsonld_types', [])[:4]) or 'none'})"},
        {"id": "images_alt", "label": "Image alt attributes", "status": "pass" if total_imgs == 0 or imgs_no_alt == 0 else "partial", "evidence": f"{total_imgs - imgs_no_alt}/{total_imgs} with alt"},
    ])

    findings.sort(key=lambda f: f["priority_score"], reverse=True)
    return {
        "score": overall,
        "method": "observed",
        "status": "complete",
        "note": "Transparent weighted score derived solely from observed crawl data: Technical 28%, On-Page 24%, Content 20%, Media & Links 14%, Structured Data 14%.",
        "categories": cats,
        "findings": findings,
        "checks": checks,
        "summary": {
            "pages_crawled": n,
            "missing_titles": missing_titles,
            "missing_descriptions": missing_descs,
            "duplicate_titles": len(dup_titles),
            "duplicate_descriptions": len(dup_descs),
            "images_total": total_imgs,
            "images_missing_alt": imgs_no_alt,
            "broken_links_confirmed": len(confirmed_broken),
            "broken_links_inconclusive": len([b for b in broken_links if b.get("state") == "inconclusive"]),
            "avg_word_count": round(sum(p.get("word_count", 0) for p in pages) / n),
            "avg_flesch": round(sum(p.get("flesch_reading_ease", 0) for p in pages) / n, 1),
        },
    }
