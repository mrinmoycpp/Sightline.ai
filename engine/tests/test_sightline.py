"""Sightline SaaS engine tests: SSRF safety, crawl, SEO/AEO/GEO, schema, reports, FastAPI."""
from __future__ import annotations

import base64
import json
import os
from pathlib import Path
from typing import Any, Dict

import pytest
from fastapi.testclient import TestClient

from egeo import url_audit
from sightline import aeo_engine, competitor_engine, crawler, drift_engine, geo_engine, report_builder, schema_studio, seo_engine
from sightline.api import app

os.environ.setdefault("ENGINE_AUTH_TOKEN", "test-engine-token")
os.environ.setdefault("GEO_EVAL_MOCK", "1")
HEADERS = {"X-Engine-Token": os.environ["ENGINE_AUTH_TOKEN"]}

SAMPLE_HTML = """<!doctype html>
<html lang="en">
<head>
  <title>Acme Analytics | SEO Intelligence for Growing Teams</title>
  <meta name="description" content="Acme Analytics helps marketing teams audit SEO, AEO and GEO readiness with transparent observed data and actionable recommendations.">
  <link rel="canonical" href="https://acme.example/">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta property="og:title" content="Acme Analytics">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme Analytics","url":"https://acme.example"}</script>
</head>
<body>
<main>
<h1>What is GEO optimization?</h1>
<p>GEO optimization is the practice of structuring factual, well-attributed content so generative answer engines can understand and cite your brand. Acme Analytics measures 10 evidence signals in 2026.</p>
<h2>How does Acme Analytics work?</h2>
<p>It crawls your public pages safely, checks robots.txt and AI crawler policies, and reports prioritized technical issues in 3 clear steps.</p>
<ul><li>Safe crawl</li><li>Transparent scoring</li><li>Actionable fixes</li></ul>
<a href="/pricing">Pricing</a>
<img src="/logo.png" alt="Acme Analytics logo">
</main>
</body>
</html>
"""


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


def _fake_fetch(url: str, **kwargs: Any) -> url_audit.FetchResult:
    if url.endswith("/robots.txt"):
        body = "User-agent: *\nAllow: /\nSitemap: https://acme.example/sitemap.xml\n".encode()
        ctype = "text/plain"
        status = 200
    elif url.endswith("/llms.txt"):
        body = b"# Acme\n> Transparent SEO and GEO analytics"
        ctype = "text/plain"
        status = 200
    elif url.endswith("/sitemap.xml"):
        body = b'<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://acme.example/</loc></url></urlset>'
        ctype = "application/xml"
        status = 200
    else:
        body = SAMPLE_HTML.encode()
        ctype = "text/html; charset=utf-8"
        status = 200
    return url_audit.FetchResult(url=url, status=status, text=body.decode("utf-8", "replace"), content_type=ctype)


@pytest.fixture
def mocked_crawl(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(crawler, "guarded_fetch", _fake_fetch)
    monkeypatch.setattr(url_audit, "guarded_fetch", _fake_fetch)


def test_ssrf_blocks_private_metadata_and_localhost() -> None:
    for target in (
        "http://127.0.0.1/admin",
        "http://localhost:4000/api/health",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/",
        "file:///etc/passwd",
        "http://[::ffff:127.0.0.1]/",
    ):
        with pytest.raises(url_audit.AuditError):
            url_audit.guarded_fetch(target, deadline=__import__("time").monotonic() + 2.0)


def test_crawl_and_three_engines_from_observed_html(mocked_crawl: None) -> None:
    crawl = crawler.crawl_website("https://acme.example/", max_pages=1)
    assert crawl["pages_crawled"] == 1
    page = crawl["pages"][0]
    assert page["title"].startswith("Acme Analytics")
    assert page["canonical"] == "https://acme.example/"
    assert page["jsonld_types"] == ["Organization"]
    assert crawl["robots"]["exists"] is True
    assert crawl["llms_txt"]["exists"] is True
    assert crawl["sitemap"]["urls"] == ["https://acme.example/"]

    seo = seo_engine.evaluate_seo(crawl)
    aeo = aeo_engine.evaluate_aeo(crawl)
    geo = geo_engine.evaluate_geo(crawl)
    assert seo["method"] == "observed" and 0 <= seo["score"] <= 100
    assert aeo["score"] is not None and 0 <= aeo["score"] <= 100
    assert geo["score"] is not None and 0 <= geo["score"] <= 100
    assert len(geo["egeo_features"]) == 10
    assert geo["ai_citations_observed"] is False
    assert "not a measure" in aeo["note"].lower() or "not a measure" in aeo["note"].lower() or "live answer-engine" in aeo["note"]


def test_bot_challenge_is_unverifiable_not_scored(monkeypatch: pytest.MonkeyPatch) -> None:
    def challenge_fetch(url: str, **kwargs: Any) -> url_audit.FetchResult:
        html = "<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing</body></html>"
        return url_audit.FetchResult(url=url, status=403, text=html, content_type="text/html")
    monkeypatch.setattr(crawler, "guarded_fetch", challenge_fetch)
    crawl = crawler.crawl_website("https://acme.example/", max_pages=1)
    assert seo_engine.evaluate_seo(crawl)["status"] == "unverifiable"
    assert aeo_engine.evaluate_aeo(crawl)["status"] == "unverifiable"
    assert geo_engine.evaluate_geo(crawl)["status"] == "unverifiable"


@pytest.mark.parametrize("schema_type", [t["type"] for t in schema_studio.SCHEMA_TYPES])
def test_schema_studio_generates_and_validates_all_types(schema_type: str) -> None:
    result = schema_studio.generate_jsonld(schema_type, {"name": "Acme", "url": "https://acme.example"})
    assert result["json_ld"]["@type"] == schema_type
    assert result["validation"]["valid"] is True


def test_report_builder_all_formats() -> None:
    report = report_builder.report_from_audit({"url": "https://acme.example", "crawl": {"pages_crawled": 1},
        "seo": {"score": 82, "note": "observed", "categories": {"technical": 90}, "findings": []},
        "aeo": {"score": 70, "categories": {}}, "geo": {"score": 65, "categories": {}}})
    for fmt, magic in [("pdf", b"%PDF"), ("csv", b"metric"), ("json", b"{"), ("md", b"#")]:
        data = report_builder.build_report_bytes(report, fmt, branding={"company_name": "Client Brand"})
        assert magic in data[:200]


def test_competitor_and_drift_engines(mocked_crawl: None) -> None:
    comp = competitor_engine.compare_domains("https://acme.example/", ["https://acme.example/"], max_pages=1)
    assert len(comp["domains"]) == 2
    assert comp["domains"][0]["scores"]["seo"] is not None
    assert comp["method"].startswith("observed_crawl")
    drift = drift_engine.compare_snapshots(
        {"seo": {"score": 90, "checks": [{"id": "title", "status": "pass"}], "findings": []}},
        {"seo": {"score": 70, "checks": [{"id": "title", "status": "fail"}], "findings": [{"code": "jsonld_missing", "severity": "high", "title": "No JSON-LD", "priority_score": 70}]}},
    )
    assert drift["counts"]["Critical"] >= 1
    assert any(c["type"] == "score_delta" for c in drift["changes"])


def test_api_rejects_missing_token(client: TestClient) -> None:
    assert client.post("/v1/fidelity/check", json={"original": "a", "rewritten": "a"}).status_code == 401


def test_api_analyze_and_report(client: TestClient, mocked_crawl: None) -> None:
    r = client.post("/v1/analyze", headers=HEADERS, json={"url": "https://acme.example/", "max_pages": 1})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["seo"]["score"] is not None and body["geo"]["score"] is not None
    rep = client.post("/v1/reports/generate", headers=HEADERS,
                      json={"fmt": "pdf", "report": report_builder.report_from_audit(body)})
    assert rep.status_code == 200
    assert base64.b64decode(rep.json()["content_base64"]).startswith(b"%PDF")


def test_api_optimize_fidelity_and_schema(client: TestClient) -> None:
    content = ("---\ntitle: Best Running Shoes\ndescription: Durable running shoes for daily training with "
               "12mm drop and 280g weight and a 2-year warranty.\n---\n\n# Best Running Shoes\n\n"
               "These durable running shoes are built for daily training. They weigh 280g and feature a "
               "12mm heel-to-toe drop. See [specs](https://example.org/specs) for details.\n")
    r = client.post("/v1/optimize", headers=HEADERS, json={"content": content})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["fidelity"]["status"] in ("passed", "repaired", "rejected", "lossy_allowed")
    assert data["ranker_provenance"] == "mock"
    assert data["analysis"]["scores"]
    fid = client.post("/v1/fidelity/check", headers=HEADERS, json={"original": "See https://a.test and 12mm", "rewritten": "See https://b.test and 12mm"})
    assert fid.json()["passed"] is False
    sch = client.post("/v1/schema/generate", headers=HEADERS, json={"schema_type": "FAQPage", "data": {"name": "FAQ"}})
    assert sch.json()["json_ld"]["@type"] == "FAQPage"


def test_api_evaluations_collectors_and_monitoring(client: TestClient) -> None:
    ev = client.post("/v1/evaluations/run", headers=HEADERS, json={"dataset": "geo_smoke.jsonl", "limit": 2})
    assert ev.status_code == 200 and "win_rate" in ev.json()
    ds = client.post("/v1/evaluations/datasets/import", headers=HEADERS,
                     json={"name": "unit_test.jsonl", "content": json.dumps({"query": "q", "candidates": [{"id": "a", "title": "A", "description": "desc"}]})})
    assert ds.json()["valid"] == 1
    boot = client.post("/v1/monitoring/bootstrap", headers=HEADERS, json={"workspace_id": "ws-pytest"})
    assert boot.status_code == 200
    doc = client.post("/v1/monitoring/doctor", headers=HEADERS, json={"workspace_id": "ws-pytest"})
    assert doc.status_code == 200 and "problems" in doc.json()
    col = client.post("/v1/collectors/run", headers=HEADERS,
                      json={"workspace_id": "ws-pytest", "collector": "serp", "queries": ["test query"],
                            "target_domain": "acme.example", "fixture": "serp_brave_response.json"})
    assert col.status_code == 200 and col.json()["collector"] == "serp"


def test_api_invalid_url_is_rejected(client: TestClient) -> None:
    r = client.post("/v1/analyze", headers=HEADERS, json={"url": "http://127.0.0.1/secret"})
    assert r.status_code == 400
