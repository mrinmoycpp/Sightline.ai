"""Server-side report generation (PDF via ReportLab, CSV, JSON, Markdown).

Supports optional white-label branding on Agency plans. All values come from
persisted audit/optimization/competitor/evaluation/monitoring records — never fabricated.
"""
from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def _stringify(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)[:600]
    return str(value)


def _flatten(obj: Any, prefix: str = "") -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            key = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, (dict, list)) and v:
                out.update(_flatten(v, key))
            elif not isinstance(v, (dict, list)):
                out[key] = v
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            out.update(_flatten(item, f"{prefix}[{i}]"))
    return out


def build_markdown(report: Dict[str, Any], *, branding: Optional[Dict[str, str]] = None) -> str:
    title = report.get("title", "Sightline Report")
    brand = (branding or {}).get("company_name", "Sightline")
    lines = [f"# {title}", ""]
    lines.append(f"*Generated {datetime.now(timezone.utc).isoformat()} · {brand}*")
    lines.append("")
    if report.get("subtitle"):
        lines += [report["subtitle"], ""]
    for note in report.get("notes", []):
        lines += [f"> {note}", ""]
    for section in report.get("sections", []):
        lines += [f"## {section.get('title', 'Section')}", ""]
        if section.get("text"):
            lines += [section["text"], ""]
        rows = section.get("rows") or []
        if rows and isinstance(rows[0], dict):
            headers = list(dict.fromkeys(k for row in rows[:20] for k in row.keys()))
            lines.append("| " + " | ".join(headers) + " |")
            lines.append("| " + " | ".join("---" for _ in headers) + " |")
            for row in rows[:200]:
                lines.append("| " + " | ".join(_stringify(row.get(h)).replace("|", "\\|").replace("\n", " ") for h in headers) + " |")
            lines.append("")
        elif section.get("data") is not None:
            lines.append("```json")
            lines.append(json.dumps(section["data"], indent=2, ensure_ascii=False, default=str)[:12000])
            lines.append("```")
            lines.append("")
    return "\n".join(lines)


def build_csv(report: Dict[str, Any]) -> bytes:
    rows: List[Dict[str, Any]] = []
    for section in report.get("sections", []):
        sec_rows = section.get("rows")
        if isinstance(sec_rows, list):
            for row in sec_rows:
                if isinstance(row, dict):
                    rows.append({"section": section.get("title", ""), **row})
    if not rows:
        rows = [_flatten(report)]
    headers = list(dict.fromkeys(k for r in rows for k in r.keys()))
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=headers, extrasaction="ignore")
    writer.writeheader()
    for r in rows:
        writer.writerow({h: _stringify(r.get(h)) for h in headers})
    return buf.getvalue().encode("utf-8")


def build_pdf(report: Dict[str, Any], *, branding: Optional[Dict[str, str]] = None) -> bytes:
    brand = branding or {}
    company = brand.get("company_name", "Sightline")
    accent_hex = brand.get("accent_color", "#0D6E52").lstrip("#")
    try:
        accent = colors.HexColor("#" + accent_hex)
    except Exception:
        accent = colors.HexColor("#0D6E52")

    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="SightlineTitle", parent=styles["Title"], fontSize=19, leading=24, textColor=colors.HexColor("#12211C")))
    styles.add(ParagraphStyle(name="SightlineH2", parent=styles["Heading2"], fontSize=12.5, leading=16, textColor=accent, spaceBefore=12))
    styles.add(ParagraphStyle(name="SightlineBody", parent=styles["BodyText"], fontSize=8.5, leading=11.5))
    styles.add(ParagraphStyle(name="SightlineCell", parent=styles["BodyText"], fontSize=7.2, leading=9))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=16 * mm, bottomMargin=16 * mm, title=str(report.get("title", "Report")))
    story: List[Any] = []
    story.append(Paragraph(_esc(str(report.get("title", "Sightline Report"))), styles["SightlineTitle"]))
    story.append(Paragraph(_esc(f"{company} · Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}"), styles["SightlineBody"]))
    if report.get("subtitle"):
        story.append(Spacer(1, 4))
        story.append(Paragraph(_esc(str(report["subtitle"])), styles["SightlineBody"]))
    for note in report.get("notes", []):
        story.append(Spacer(1, 3))
        story.append(Paragraph(_esc("Note: " + str(note)), styles["SightlineBody"]))

    for section in report.get("sections", []):
        story.append(Paragraph(_esc(str(section.get("title", "Section"))), styles["SightlineH2"]))
        if section.get("text"):
            story.append(Paragraph(_esc(str(section["text"])), styles["SightlineBody"]))
        rows = section.get("rows") or []
        if rows and isinstance(rows[0], dict):
            headers = list(dict.fromkeys(k for row in rows[:30] for k in row.keys()))[:7]
            data = [[Paragraph(_esc(h), styles["SightlineCell"]) for h in headers]]
            for row in rows[:60]:
                data.append([Paragraph(_esc(_stringify(row.get(h))[:180]), styles["SightlineCell"]) for h in headers])
            avail = A4[0] - 32 * mm
            col_w = avail / max(1, len(headers))
            table = Table(data, colWidths=[col_w] * len(headers), repeatRows=1)
            table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), accent),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#D5DDD9")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F6F8F7")]),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]))
            story.append(table)
        elif section.get("data") is not None:
            story.append(Paragraph(_esc(json.dumps(section["data"], ensure_ascii=False, default=str)[:4000]).replace("\n", "<br/>"), styles["SightlineCell"]))
        story.append(Spacer(1, 6))
    doc.build(story)
    return buf.getvalue()


def _esc(text: str) -> str:
    return (str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def build_report_bytes(report: Dict[str, Any], fmt: str, *, branding: Optional[Dict[str, str]] = None) -> bytes:
    fmt = (fmt or "json").lower()
    if fmt == "pdf":
        return build_pdf(report, branding=branding)
    if fmt == "csv":
        return build_csv(report)
    if fmt == "md" or fmt == "markdown":
        return build_markdown(report, branding=branding).encode("utf-8")
    if fmt == "json":
        return json.dumps(report, indent=2, ensure_ascii=False, default=str).encode("utf-8")
    raise ValueError(f"Unsupported format: {fmt}")


CONTENT_TYPES = {
    "pdf": "application/pdf",
    "csv": "text/csv; charset=utf-8",
    "json": "application/json; charset=utf-8",
    "md": "text/markdown; charset=utf-8",
    "markdown": "text/markdown; charset=utf-8",
}


def report_from_audit(audit: Dict[str, Any]) -> Dict[str, Any]:
    """Convert a combined sightline audit result into a generic report payload."""
    sections: List[Dict[str, Any]] = []
    for dim in ("seo", "aeo", "geo"):
        part = audit.get(dim) or {}
        sections.append({
            "title": f"{dim.upper()} Assessment",
            "text": part.get("note", ""),
            "rows": [
                {"metric": k, "value": v}
                for k, v in (part.get("categories") or {}).items()
            ] + ([{"metric": "Overall score", "value": part.get("score")}] if part.get("score") is not None else []),
        })
    findings = (audit.get("seo") or {}).get("findings", [])
    sections.append({
        "title": "Prioritized Issues & Opportunities",
        "rows": [
            {"priority": f["priority_score"], "severity": f["severity"], "title": f["title"],
             "recommendation": f["recommendation"], "url": f.get("url", ""), "provenance": f.get("provenance", "")}
            for f in findings[:60]
        ],
    })
    return {
        "title": f"SEO / AEO / GEO Audit — {audit.get('url', '')}",
        "subtitle": f"Pages crawled: {audit.get('crawl', {}).get('pages_crawled', 0)} · Method: SSRF-guarded live crawl",
        "notes": [
            "Scores are transparent rubrics over observed crawl data and deterministic heuristics.",
            "They are NOT live search rankings or AI citation measurements.",
        ],
        "sections": sections,
    }
