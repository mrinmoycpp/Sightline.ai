"""Answer Engine Optimization (AEO) Analysis & FAQ/Answer Block Generator."""
from __future__ import annotations

import re
from typing import Any, Dict, List

_QUESTION_START = re.compile(
    r"^(?:what|how|why|when|where|who|which|can|does|do|is|are|should|will|would|could)\b",
    re.IGNORECASE,
)


def evaluate_aeo(crawl: Dict[str, Any]) -> Dict[str, Any]:
    """Assess direct-answer readiness, question coverage, semantic structure, and FAQ opportunities."""
    pages = crawl.get("pages", [])
    if not pages:
        return {"score": None, "method": "heuristic", "status": "unverifiable", "signals": {}, "opportunities": [], "suggested_faqs": []}

    primary = pages[0]
    if primary.get("is_bot_challenge"):
        return {
            "score": None,
            "method": "heuristic",
            "status": "unverifiable",
            "note": "Bot challenge encountered; AEO analysis skipped.",
            "signals": {},
            "opportunities": [],
            "suggested_faqs": [],
        }

    headings = primary.get("headings", [])
    paragraphs = primary.get("paragraphs", [])
    full_text = primary.get("full_text", "")
    lower = full_text.lower()
    jsonld_types = [t.lower() for t in primary.get("jsonld_types", [])]

    question_headings = [
        h["text"] for h in headings
        if h["text"].strip().endswith("?") or _QUESTION_START.match(h["text"].strip())
    ]

    # Concise direct-answer paragraphs (25–75 words — easy for answer engines to extract)
    concise_answers = [p for p in paragraphs if 22 <= len(p.split()) <= 80]

    # First paragraph clarity check (lead with direct explanation)
    opening = paragraphs[0] if paragraphs else ""
    opening_words = len(opening.split())
    has_direct_opening = 15 <= opening_words <= 90 and bool(
        re.search(r"\b(is|are|helps|provides|lets|enables|delivers|offers|means)\b", opening.lower())
    )

    has_faq_schema = "faqpage" in jsonld_types
    has_howto_schema = "howto" in jsonld_types
    has_faq_section = primary.get("has_faq_markup", False) or any(
        "faq" in h["text"].lower() or "frequently asked" in h["text"].lower()
        for h in headings
    )

    # Conversational search phrases
    conv_markers = ("how to", "what is", "why use", "best for", "step by step", "for beginners", "compared to", "vs ", "versus", "frequently asked")
    conv_hits = sum(1 for m in conv_markers if m in lower)

    # Definition / entity relationship patterns
    has_lists = primary.get("list_items", 0) >= 3
    has_tables = primary.get("tables", 0) >= 1
    semantic_landmarks = sum([
        bool(primary.get("has_main_landmark")),
        bool(primary.get("has_nav_landmark")),
        bool(primary.get("has_footer_landmark")),
    ])

    # Transparent weighted heuristic score (0..100)
    question_score = min(100, len(question_headings) * 28 + (20 if has_faq_section else 0))
    answer_clarity_score = min(100, (40 if has_direct_opening else 15) + min(45, len(concise_answers) * 15) + (15 if primary.get("avg_sentence_words", 30) <= 22 else 0))
    conversational_score = min(100, conv_hits * 22 + (15 if has_faq_section else 0))
    structure_score = min(100, (35 if has_lists else 0) + (25 if has_tables else 0) + (20 if len(headings) >= 3 else len(headings) * 7) + semantic_landmarks * 7)
    schema_score = min(100, (45 if jsonld_types else 0) + (35 if has_faq_schema else 0) + (20 if has_howto_schema or "article" in jsonld_types or "product" in jsonld_types else 0))

    overall = round(
        question_score * 0.22
        + answer_clarity_score * 0.28
        + conversational_score * 0.16
        + structure_score * 0.20
        + schema_score * 0.14
    )

    opportunities: List[Dict[str, Any]] = []
    if len(question_headings) < 2:
        opportunities.append({
            "code": "add_question_headings",
            "severity": "high",
            "title": "Add question-based H2/H3 headings",
            "recommendation": "Turn core buyer questions into explicit H2/H3 headings followed by a concise 40–60 word direct answer.",
            "provenance": "heuristic",
        })
    if not has_direct_opening:
        opportunities.append({
            "code": "lead_with_direct_answer",
            "severity": "high",
            "title": "Strengthen opening direct-answer summary",
            "recommendation": "State plainly what the page offers, who it serves, and the concrete problem it solves within the first 2–3 sentences.",
            "provenance": "heuristic",
        })
    if not has_faq_section:
        opportunities.append({
            "code": "add_faq_block",
            "severity": "medium",
            "title": "Add a concise FAQ section",
            "recommendation": "Include 4–6 real customer questions with verifiable, non-promotional answers. Note: Google restricted FAQ rich results in 2023–2026, yet structured FAQs remain useful for answer extraction and semantic clarity.",
            "provenance": "heuristic",
        })
    if not has_lists:
        opportunities.append({
            "code": "add_bulleted_steps",
            "severity": "medium",
            "title": "Use structured lists for steps and features",
            "recommendation": "Answer engines extract bulleted lists and numbered steps far more reliably than dense prose blocks.",
            "provenance": "heuristic",
        })
    if not has_tables:
        opportunities.append({
            "code": "add_comparison_table",
            "severity": "low",
            "title": "Add a concise comparison or specification table",
            "recommendation": "Summarize plans, specs, or alternatives in clean HTML tables so answer engines can parse attributes accurately.",
            "provenance": "heuristic",
        })

    # Generate evidence-grounded FAQ suggestions derived purely from observed page title/headings (no invented facts!)
    topic = (primary.get("h1_list") or [primary.get("title") or "this service"])[0]
    suggested_faqs: List[Dict[str, str]] = [
        {
            "question": f"What is {topic[:80]}?",
            "answer_draft": (opening[:280] if opening else f"[FILL: Provide a 40-60 word factual definition of {topic[:60]} based strictly on your product/service.]"),
            "needs_review": not bool(opening),
        },
        {
            "question": f"Who is {topic[:80]} best suited for?",
            "answer_draft": f"[FILL: State clearly the target audience, use cases, and prerequisites for {topic[:60]}.]",
            "needs_review": True,
        },
        {
            "question": f"How does {topic[:80]} work?",
            "answer_draft": "[FILL: Outline 3-5 factual steps explaining how a customer gets started or achieves the stated outcome.]",
            "needs_review": True,
        },
    ]
    for qh in question_headings[:3]:
        suggested_faqs.append({
            "question": qh if qh.endswith("?") else f"{qh}?",
            "answer_draft": "[FILL: Keep the existing answer concise (40-60 words) directly beneath this heading.]",
            "needs_review": True,
        })

    return {
        "score": overall,
        "method": "heuristic",
        "status": "complete",
        "note": "Heuristic AEO readiness assessment based on observed DOM structure, question patterns, and answer conciseness. Not a measure of live answer-engine citations.",
        "categories": {
            "question_coverage": question_score,
            "answer_clarity": answer_clarity_score,
            "conversational_intent": conversational_score,
            "semantic_structure": structure_score,
            "schema_alignment": schema_score,
        },
        "signals": {
            "question_headings_count": len(question_headings),
            "question_headings": question_headings[:10],
            "concise_answer_blocks": len(concise_answers),
            "has_direct_opening": has_direct_opening,
            "has_faq_section": has_faq_section,
            "has_faq_schema": has_faq_schema,
            "has_lists": has_lists,
            "has_tables": has_tables,
            "conversational_markers_hit": conv_hits,
            "semantic_landmarks": semantic_landmarks,
        },
        "opportunities": opportunities,
        "suggested_faqs": suggested_faqs,
    }
