"""Deterministic drift detection between two persisted audit snapshots."""
from __future__ import annotations

from typing import Any, Dict, List


def compare_snapshots(baseline: Dict[str, Any], current: Dict[str, Any]) -> Dict[str, Any]:
    """Compare two audit snapshots (scores, checks, findings) and classify drift."""
    changes: List[Dict[str, Any]] = []
    for dim in ("seo", "aeo", "geo"):
        b = (baseline.get(dim) or {}).get("score")
        c = (current.get(dim) or {}).get("score")
        if b is None or c is None:
            continue
        delta = round(c - b, 1)
        if delta <= -10:
            severity = "Critical"
        elif delta <= -3:
            severity = "Warning"
        elif delta >= 3:
            severity = "Improvement"
        else:
            severity = "Info"
        if severity != "Info":
            changes.append({
                "type": "score_delta",
                "dimension": dim.upper(),
                "baseline": b,
                "current": c,
                "delta": delta,
                "severity": severity,
                "provenance": (current.get(dim) or {}).get("method", "unknown"),
            })

    b_checks = {x["id"]: x["status"] for x in (baseline.get("seo") or {}).get("checks", [])}
    c_checks = {x["id"]: x["status"] for x in (current.get("seo") or {}).get("checks", [])}
    for cid, cstatus in c_checks.items():
        bstatus = b_checks.get(cid)
        if bstatus is not None and bstatus != cstatus:
            regressed = (bstatus == "pass" and cstatus in ("fail", "unverifiable")) or (
                bstatus == "partial" and cstatus == "fail"
            )
            changes.append({
                "type": "check_change",
                "check": cid,
                "baseline": bstatus,
                "current": cstatus,
                "severity": "Critical" if regressed else ("Improvement" if cstatus == "pass" else "Warning"),
                "provenance": "observed",
            })

    b_codes = {f["code"] for f in (baseline.get("seo") or {}).get("findings", [])}
    c_findings = (current.get("seo") or {}).get("findings", [])
    for f in c_findings:
        if f["code"] not in b_codes and f.get("severity") in ("critical", "high"):
            changes.append({
                "type": "new_finding",
                "code": f["code"],
                "title": f["title"],
                "severity": "Critical" if f["severity"] == "critical" else "Warning",
                "provenance": f.get("provenance", "observed"),
            })

    order = {"Critical": 0, "Warning": 1, "Improvement": 2, "Info": 3}
    changes.sort(key=lambda x: order.get(x["severity"], 9))
    counts: Dict[str, int] = {}
    for c in changes:
        counts[c["severity"]] = counts.get(c["severity"], 0) + 1
    return {
        "method": "deterministic_snapshot_diff",
        "counts": counts,
        "changes": changes,
        "note": "Comparison of observed crawl/check states and transparent rubric scores between two saved audits.",
    }
