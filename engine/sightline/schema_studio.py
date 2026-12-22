"""Structured Data Studio — JSON-LD generation, Draft-07 validation, and Google feature guidance."""
from __future__ import annotations

import json
from typing import Any, Dict, List

import jsonschema

SCHEMA_TYPES: List[Dict[str, Any]] = [
    {"type": "Organization", "tier": "P0", "description": "Establishes brand identity, logo, and verified profiles for Knowledge Graph & AI entities.", "google_status": "active"},
    {"type": "WebSite", "tier": "P0", "description": "Declares site identity and canonical URL.", "google_status": "partial", "note": "Sitelinks Search Box rich result was retired by Google in Nov 2024; core WebSite identity markup remains valid."},
    {"type": "LocalBusiness", "tier": "P0", "description": "Physical address, opening hours, phone, and geo-coordinates for local search & AI recommendations.", "google_status": "active"},
    {"type": "Article", "tier": "P1", "description": "Marks editorial content with headline, author, published/modified dates, and publisher.", "google_status": "active"},
    {"type": "BreadcrumbList", "tier": "P1", "description": "Communicates page hierarchy within your site architecture.", "google_status": "active"},
    {"type": "Product", "tier": "P2", "description": "Product name, brand, offers, pricing, currency, and availability.", "google_status": "active"},
    {"type": "Service", "tier": "P2", "description": "Service offerings, provider organization, and area served.", "google_status": "semantic"},
    {"type": "SoftwareApplication", "tier": "P2", "description": "SaaS/app metadata including category, OS, and pricing.", "google_status": "active"},
    {"type": "FAQPage", "tier": "P3", "description": "Explicit Q&A pairs aiding semantic clarity and answer extraction.", "google_status": "restricted", "note": "Google restricted FAQ rich results to authoritative gov/health sites (and phased broader rich-result visibility). Still valid Schema.org semantic markup."},
    {"type": "HowTo", "tier": "P3", "description": "Step-by-step instructional markup.", "google_status": "retired", "note": "Google retired HowTo rich results in Sept 2023. Useful only for semantic clarity."},
    {"type": "Review", "tier": "P4", "description": "Structured customer review rating and author attribution. Never fabricate ratings.", "google_status": "active"},
]

_ENVELOPE_SCHEMA: Dict[str, Any] = {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "type": "object",
    "required": ["@context"],
    "properties": {
        "@context": {"anyOf": [{"type": "string"}, {"type": "object"}, {"type": "array"}]},
        "@type": {"anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}]},
        "@graph": {"type": "array", "items": {"type": "object"}},
    },
    "anyOf": [{"required": ["@type"]}, {"required": ["@graph"]}],
}


def generate_jsonld(schema_type: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """Generate clean Schema.org JSON-LD using explicit user fields (preserving [FILL: ...] for omitted specifics)."""
    name = data.get("name") or "[FILL: Brand or Page Name]"
    url = data.get("url") or "https://example.com"
    desc = data.get("description") or "[FILL: Concise factual description]"
    logo = data.get("logo") or "[FILL: https://example.com/logo.png]"

    if schema_type == "Organization":
        doc: Dict[str, Any] = {
            "@context": "https://schema.org",
            "@type": "Organization",
            "name": name,
            "url": url,
            "description": desc,
            "logo": logo,
        }
        if data.get("sameAs"):
            doc["sameAs"] = data["sameAs"]
        if data.get("email"):
            doc["contactPoint"] = {"@type": "ContactPoint", "contactType": "customer support", "email": data["email"]}
    elif schema_type == "WebSite":
        doc = {"@context": "https://schema.org", "@type": "WebSite", "name": name, "url": url, "description": desc}
    elif schema_type == "LocalBusiness":
        doc = {
            "@context": "https://schema.org",
            "@type": "LocalBusiness",
            "name": name,
            "url": url,
            "description": desc,
            "telephone": data.get("telephone") or "[FILL: +91-XXXXXXXXXX]",
            "address": {
                "@type": "PostalAddress",
                "streetAddress": data.get("streetAddress") or "[FILL: Street Address]",
                "addressLocality": data.get("city") or "[FILL: City]",
                "addressRegion": data.get("region") or "[FILL: State/Region]",
                "postalCode": data.get("postalCode") or "[FILL: Postal Code]",
                "addressCountry": data.get("country") or "IN",
            },
        }
    elif schema_type == "Article":
        doc = {
            "@context": "https://schema.org",
            "@type": "Article",
            "headline": name,
            "description": desc,
            "mainEntityOfPage": url,
            "author": {"@type": "Person", "name": data.get("author") or "[FILL: Author Name]"},
            "publisher": {"@type": "Organization", "name": data.get("publisher") or name, "logo": {"@type": "ImageObject", "url": logo}},
            "datePublished": data.get("datePublished") or "[FILL: YYYY-MM-DD]",
            "dateModified": data.get("dateModified") or data.get("datePublished") or "[FILL: YYYY-MM-DD]",
        }
    elif schema_type == "BreadcrumbList":
        items = data.get("items") or [{"name": "Home", "url": url}, {"name": name, "url": url}]
        doc = {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": idx + 1, "name": it.get("name", ""), "item": it.get("url", url)}
                for idx, it in enumerate(items)
            ],
        }
    elif schema_type == "Product":
        doc = {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": name,
            "description": desc,
            "url": url,
            "brand": {"@type": "Brand", "name": data.get("brand") or "[FILL: Brand Name]"},
            "offers": {
                "@type": "Offer",
                "url": url,
                "priceCurrency": data.get("currency") or "INR",
                "price": str(data.get("price") or "[FILL: 0.00]"),
                "availability": "https://schema.org/InStock",
            },
        }
    elif schema_type == "Service":
        doc = {
            "@context": "https://schema.org",
            "@type": "Service",
            "name": name,
            "description": desc,
            "provider": {"@type": "Organization", "name": data.get("provider") or "[FILL: Provider Name]", "url": url},
            "areaServed": data.get("areaServed") or "[FILL: Country or Region]",
            "serviceType": data.get("serviceType") or name,
        }
    elif schema_type == "SoftwareApplication":
        doc = {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            "name": name,
            "applicationCategory": data.get("category") or "BusinessApplication",
            "operatingSystem": data.get("operatingSystem") or "Web",
            "description": desc,
            "url": url,
            "offers": {
                "@type": "Offer",
                "price": str(data.get("price") if data.get("price") is not None else "[FILL: 0]"),
                "priceCurrency": data.get("currency") or "INR",
            },
        }
    elif schema_type == "FAQPage":
        faqs = data.get("faqs") or [
            {"question": f"What is {name}?", "answer": desc},
            {"question": f"Who is {name} designed for?", "answer": "[FILL: Verified audience description]"},
        ]
        doc = {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": [
                {"@type": "Question", "name": f["question"], "acceptedAnswer": {"@type": "Answer", "text": f["answer"]}}
                for f in faqs
            ],
        }
    elif schema_type == "HowTo":
        steps = data.get("steps") or [{"name": "Step 1", "text": "[FILL: First step]"}]
        doc = {
            "@context": "https://schema.org",
            "@type": "HowTo",
            "name": name,
            "description": desc,
            "step": [{"@type": "HowToStep", "position": i + 1, "name": s["name"], "text": s["text"]} for i, s in enumerate(steps)],
        }
    elif schema_type == "Review":
        doc = {
            "@context": "https://schema.org",
            "@type": "Review",
            "itemReviewed": {"@type": "Thing", "name": name},
            "author": {"@type": "Person", "name": data.get("author") or "[FILL: Reviewer Name]"},
            "reviewRating": {"@type": "Rating", "ratingValue": str(data.get("ratingValue") or "[FILL: 1-5]"), "bestRating": "5"},
            "reviewBody": desc,
        }
    else:
        raise ValueError(f"Unsupported schema type: {schema_type}")

    validation = validate_jsonld(doc)
    meta = next((s for s in SCHEMA_TYPES if s["type"] == schema_type), {"type": schema_type, "google_status": "semantic"})
    return {
        "schema_type": schema_type,
        "json_ld": doc,
        "html_script_tag": f'<script type="application/ld+json">\n{json.dumps(doc, indent=2, ensure_ascii=False)}\n</script>',
        "validation": validation,
        "metadata": meta,
    }


def validate_jsonld(doc_or_str: Any) -> Dict[str, Any]:
    """Validate JSON-LD envelope against Draft-07 schema + Schema.org context & placeholder checks."""
    errors: List[str] = []
    warnings: List[str] = []

    if isinstance(doc_or_str, str):
        try:
            doc = json.loads(doc_or_str)
        except json.JSONDecodeError as exc:
            return {"valid": False, "errors": [f"Invalid JSON: {exc}"], "warnings": [], "placeholders_remaining": 0}
    else:
        doc = doc_or_str

    if not isinstance(doc, dict):
        return {"valid": False, "errors": ["Root JSON-LD must be an object."], "warnings": [], "placeholders_remaining": 0}

    validator = jsonschema.Draft7Validator(_ENVELOPE_SCHEMA)
    for err in validator.iter_errors(doc):
        errors.append(err.message)

    ctx = str(doc.get("@context", "")).lower()
    if "schema.org" not in ctx:
        errors.append("@context must reference https://schema.org")

    serialized = json.dumps(doc)
    placeholder_count = serialized.count("[FILL:")
    if placeholder_count > 0:
        warnings.append(f"{placeholder_count} [FILL: ...] placeholder(s) must be replaced with verified facts before deploying.")

    types_found: List[str] = []
    t = doc.get("@type")
    if isinstance(t, str):
        types_found.append(t)
    elif isinstance(t, list):
        types_found.extend([x for x in t if isinstance(x, str)])
    if "FAQPage" in types_found:
        warnings.append("Google restricted FAQ rich results; deploy for semantic clarity rather than expecting rich snippets.")
    if "HowTo" in types_found:
        warnings.append("Google retired HowTo rich results in September 2023.")

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "types": types_found,
        "placeholders_remaining": placeholder_count,
    }
