"""Internal FastAPI service exposing the Sightline + eGEOagents v2.5.4 engine.

Only reachable on the private Docker network from `backend/`, authenticated with a
constant-time shared secret in `X-Engine-Token`. Never bind to a public interface.

Run locally:
    uvicorn sightline.api:app --host 127.0.0.1 --port 8001
"""
from __future__ import annotations

import hmac
import json
import os
import re
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

from collectors import ai_overview, page, serp
from egeo import decide, fidelity, gaps, loop, pipeline, runtimes, substrate_lint, url_audit, workspace
from sightline import aeo_engine, competitor_engine, crawler, drift_engine, geo_engine, report_builder, schema_studio, seo_engine

app = FastAPI(title="Sightline Engine API", version="1.0.0", docs_url=None, redoc_url=None, openapi_url=None)

_ROOT = Path(__file__).resolve().parent.parent
_PROMPTS = _ROOT / "prompts"
_DATASETS = _ROOT / "eval" / "datasets"
_FIXTURES = _ROOT / "collectors" / "fixtures"
_WORKSPACE_ROOT = Path(os.environ.get("ENGINE_WORKSPACE_ROOT", str(Path(tempfile.gettempdir()) / "sightline-workspaces"))).resolve()

_ENV_KEY_MAP = {
    "openai_api_key": "OPENAI_API_KEY",
    "openai_base_url": "OPENAI_BASE_URL",
    "ranker_model": "RANKER_MODEL",
    "rewriter_model": "REWRITER_MODEL",
    "meta_model": "META_MODEL",
    "brave_api_key": "BRAVE_API_KEY",
    "serpbase_api_key": "SERPBASE_API_KEY",
    "serply_api_key": "SERPLY_API_KEY",
    "goanyapi_api_key": "GOANYAPI_API_KEY",
    "monid_api_key": "MONID_API_KEY",
    "typesafe_api_key": "TYPESAFE_API_KEY",
}


def _require_token(x_engine_token: Optional[str] = Header(default=None)) -> None:
    expected = os.environ.get("ENGINE_AUTH_TOKEN", "")
    if not expected:
        raise HTTPException(status_code=503, detail="ENGINE_AUTH_TOKEN is not configured")
    if not x_engine_token or not hmac.compare_digest(x_engine_token, expected):
        raise HTTPException(status_code=401, detail="Invalid engine token")


@contextmanager
def _provider_env(keys: Optional[Dict[str, str]]) -> Iterator[None]:
    """Inject decrypted provider keys for the duration of one request only."""
    if not keys:
        yield
        return
    saved: Dict[str, Optional[str]] = {}
    try:
        for name, value in keys.items():
            env_name = _ENV_KEY_MAP.get(name.lower())
            if env_name and isinstance(value, str) and value:
                saved[env_name] = os.environ.get(env_name)
                os.environ[env_name] = value
        yield
    finally:
        for env_name, old in saved.items():
            if old is None:
                os.environ.pop(env_name, None)
            else:
                os.environ[env_name] = old


def _workspace_home(workspace_id: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", workspace_id):
        raise HTTPException(status_code=400, detail="Invalid workspace_id")
    home = (_WORKSPACE_ROOT / workspace_id).resolve()
    if _WORKSPACE_ROOT not in home.parents and home != _WORKSPACE_ROOT:
        raise HTTPException(status_code=400, detail="Invalid workspace path")
    return home


class UrlRequest(BaseModel):
    url: str
    query: Optional[str] = None
    max_pages: int = Field(default=1, ge=1, le=50)
    max_depth: int = Field(default=1, ge=0, le=3)
    check_broken_links: bool = False
    keys: Optional[Dict[str, str]] = None


class OptimizeRequest(BaseModel):
    content: str = Field(min_length=40)
    source: str = "customer-page"
    query: Optional[str] = None
    schema_type: str = "Article"
    export_format: str = "markdown"
    content_type: str = "auto"
    allow_lossy: bool = False
    keys: Optional[Dict[str, str]] = None


class FidelityRequest(BaseModel):
    original: str
    rewritten: str


class SchemaRequest(BaseModel):
    schema_type: str
    data: Dict[str, Any] = Field(default_factory=dict)
    doc: Optional[Any] = None


class CompetitorRequest(BaseModel):
    target_url: str
    competitor_urls: List[str] = Field(min_length=1, max_length=10)
    max_pages: int = Field(default=1, ge=1, le=3)


class DriftRequest(BaseModel):
    baseline: Dict[str, Any]
    current: Dict[str, Any]


class DatasetImportRequest(BaseModel):
    name: str
    content: str = Field(min_length=10)
    limit: Optional[int] = None


class EvaluationRequest(BaseModel):
    dataset: str = "geo_smoke.jsonl"
    limit: Optional[int] = None
    seed: int = 42
    temperature: float = 0.0
    ranker_model: str = "gpt-4o-mini"
    rewriter_model: str = "gpt-4o-mini"
    meta_model: str = "gpt-4o-mini"
    iters: int = 1
    keys: Optional[Dict[str, str]] = None


class GapsPlanRequest(BaseModel):
    rows: List[Dict[str, Any]]
    project: Dict[str, Any]
    project_dir: str = ""


class MonitoringActionRequest(BaseModel):
    workspace_id: str
    config: Optional[Dict[str, Any]] = None
    charter: Optional[str] = None
    domain: Optional[str] = None
    ledger_id: Optional[str] = None
    status: Optional[str] = None
    note: str = ""
    action: Optional[Dict[str, Any]] = None
    dry_run: bool = False


class CollectorRunRequest(BaseModel):
    workspace_id: str
    collector: str
    queries: List[str] = Field(default_factory=list)
    urls: List[str] = Field(default_factory=list)
    target_domain: str = ""
    engine: str = "brave"
    fixture: Optional[str] = None
    budget: Optional[int] = None
    keys: Optional[Dict[str, str]] = None


class ReportRequest(BaseModel):
    fmt: str = "pdf"
    report: Dict[str, Any]
    branding: Optional[Dict[str, str]] = None


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "sightline-engine",
        "version": "1.0.0",
        "upstream": "eGEOagents v2.5.4",
        "mock_mode": os.environ.get("GEO_EVAL_MOCK", "").lower() in {"1", "true", "yes"},
        "workspace_root": str(_WORKSPACE_ROOT),
    }


@app.post("/v1/url-audit")
def url_audit_endpoint(body: UrlRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    """Upstream eGEOagents 7-check SSRF-guarded single-URL audit + 1-section rewrite."""
    try:
        with _provider_env(body.keys):
            return url_audit.audit_url(body.url, body.query, deadline_s=25.0)
    except url_audit.AuditError as exc:
        raise HTTPException(status_code=400, detail={"code": exc.code, "message": exc.message})


@app.post("/v1/analyze")
def analyze_endpoint(body: UrlRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    """Full SSRF-safe crawl + transparent SEO/AEO/GEO assessment + upstream checks."""
    try:
        with _provider_env(body.keys):
            crawl = crawler.crawl_website(
                body.url,
                max_pages=body.max_pages,
                max_depth=body.max_depth,
                check_broken_links=body.check_broken_links,
            )
            primary_url = crawl["pages"][0]["url"] if crawl["pages"] else crawl["start_url"]
            checks = None
            features = None
            try:
                ua = url_audit.audit_url(primary_url, body.query, deadline_s=15.0)
                checks = ua.get("checks")
                features = ua.get("features")
            except url_audit.AuditError:
                pass
            return {
                "url": crawl["start_url"],
                "final_url": primary_url,
                "provenance": {"crawl": "observed", "seo": "observed", "aeo": "heuristic", "geo": "heuristic"},
                "crawl": crawl,
                "seo": seo_engine.evaluate_seo(crawl),
                "aeo": aeo_engine.evaluate_aeo(crawl),
                "geo": geo_engine.evaluate_geo(crawl),
                "upstream_checks": checks,
                "upstream_features": features,
                "analyzed_at": datetime.now(timezone.utc).isoformat(),
            }
    except url_audit.AuditError as exc:
        raise HTTPException(status_code=400, detail={"code": exc.code, "message": exc.message})


@app.post("/v1/optimize")
def optimize_endpoint(body: OptimizeRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    """Genuine eGEOagents pipeline: analyze → rank → rewrite → fidelity → rank → index."""
    with tempfile.TemporaryDirectory(prefix="sightline-opt-") as out:
        try:
            with _provider_env(body.keys):
                runtime = runtimes.get_runtime("python")
                result = pipeline.optimize_content(
                    runtime=runtime,
                    content=body.content,
                    source=body.source,
                    output_dir=Path(out),
                    query=body.query,
                    schema_type=body.schema_type,
                    export_format=body.export_format,
                    content_type=body.content_type,
                    allow_lossy=body.allow_lossy,
                )
                _, original_description, _, _ = pipeline._derive_title_and_body(body.content)
                optimized_md = ""
                for p in result.written_files:
                    if p.parent.name in ("optimized", "rejected") and p.suffix == ".md":
                        optimized_md = p.read_text(encoding="utf-8")
                        break
                return {
                    **result.summary(),
                    "rewrite_accepted": result.rewrite_accepted,
                    "original_title": result.title,
                    "original_description": original_description,
                    "rewritten_title": result.rewrite.title,
                    "rewritten_description": result.rewrite.rewritten_description,
                    "optimized_markdown": optimized_md,
                    "schema_json": result.schema.to_json(),
                    "report_markdown": (Path(out) / "report.md").read_text(encoding="utf-8")
                    if (Path(out) / "report.md").is_file() else "",
                    "analysis": result.analysis.to_dict(),
                    "ranker_provenance": "ai_assessment" if not os.environ.get("GEO_EVAL_MOCK") else "mock",
                }
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(status_code=400, detail=str(exc))


@app.post("/v1/fidelity/check")
def fidelity_endpoint(body: FidelityRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    check = fidelity.check_fidelity(body.original, body.rewritten)
    return {"passed": check.passed, "violations": list(check.violations)}


@app.get("/v1/schema/types")
def schema_types(_: None = Depends(_require_token)) -> Dict[str, Any]:
    return {"types": schema_studio.SCHEMA_TYPES}


@app.post("/v1/schema/generate")
def schema_generate(body: SchemaRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    if body.schema_type not in {t["type"] for t in schema_studio.SCHEMA_TYPES}:
        raise HTTPException(status_code=400, detail="Unsupported schema type")
    return schema_studio.generate_jsonld(body.schema_type, body.data)


@app.post("/v1/schema/validate")
def schema_validate(body: SchemaRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    return schema_studio.validate_jsonld(body.doc if body.doc is not None else body.data)


@app.post("/v1/competitors/compare")
def competitors_endpoint(body: CompetitorRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    try:
        return competitor_engine.compare_domains(body.target_url, body.competitor_urls, max_pages=body.max_pages)
    except (ValueError, url_audit.AuditError) as exc:
        raise HTTPException(status_code=400, detail=getattr(exc, "message", str(exc)))


@app.post("/v1/drift/compare")
def drift_endpoint(body: DriftRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    return drift_engine.compare_snapshots(body.baseline, body.current)


def _safe_dataset(name: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9_.-]+\.jsonl", name):
        raise HTTPException(status_code=400, detail="Invalid dataset name")
    path = (_DATASETS / name).resolve()
    if path.parent != _DATASETS.resolve():
        raise HTTPException(status_code=400, detail="Invalid dataset path")
    return path


@app.post("/v1/evaluations/datasets/import")
def datasets_import(body: DatasetImportRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    path = _safe_dataset(body.name)
    lines = [l.strip() for l in body.content.splitlines() if l.strip()]
    valid = 0
    errors: List[str] = []
    for i, line in enumerate(lines, 1):
        try:
            obj = json.loads(line)
            if not isinstance(obj, dict) or "query" not in obj or "candidates" not in obj:
                raise ValueError("expected 'query' and 'candidates' fields")
            valid += 1
        except Exception as exc:
            errors.append(f"line {i}: {exc}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return {"name": body.name, "rows": len(lines), "valid": valid, "errors": errors[:20]}


@app.get("/v1/evaluations/datasets")
def datasets_list(_: None = Depends(_require_token)) -> Dict[str, Any]:
    out = []
    for p in sorted(_DATASETS.glob("*.jsonl")):
        rows = [l for l in p.read_text(encoding="utf-8").splitlines() if l.strip()]
        out.append({"name": p.name, "rows": len(rows)})
    return {"datasets": out}


@app.post("/v1/evaluations/run")
def evaluation_run(body: EvaluationRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    path = _safe_dataset(body.dataset)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Dataset not found")
    try:
        with _provider_env(body.keys):
            return {
                **geo_eval.evaluate(
                    dataset_path=path,
                    prompts_dir=_PROMPTS,
                    ranker_model=body.ranker_model,
                    rewriter_model=body.rewriter_model,
                    temperature=body.temperature,
                    seed=body.seed,
                    limit=body.limit,
                    verbose=False,
                ),
                "provenance": "mock" if os.environ.get("GEO_EVAL_MOCK", "").lower() in {"1", "true", "yes"} else "ai_assessment",
            }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Evaluation failed: {exc}")


@app.post("/v1/evaluations/optimize-prompts")
def evaluation_optimize(body: EvaluationRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    train = _safe_dataset(body.dataset)
    val = _safe_dataset(body.dataset)
    try:
        with _provider_env(body.keys):
            return geo_eval.optimize(
                train_path=train,
                val_path=val,
                prompts_dir=_PROMPTS,
                ranker_model=body.ranker_model,
                rewriter_model=body.rewriter_model,
                meta_model=body.meta_model,
                temperature=body.temperature,
                seed=body.seed,
                iters=max(1, min(body.iters, 5)),
                apply=body.keys is None,  # only writes prompt files when no per-request override keys used
            )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Prompt optimization failed: {exc}")


def _write_temp_gaps(rows: List[Dict[str, Any]]) -> Path:
    fd, name = tempfile.mkstemp(prefix="sightline-gaps-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False)
    return Path(name)


@app.post("/v1/gaps/plan")
def gaps_plan(body: GapsPlanRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    try:
        gi = gaps.load_gaps(_write_temp_gaps(body.rows))
        pdir = Path(body.project_dir) if body.project_dir else _WORKSPACE_ROOT
        plan = gaps.plan_fixes(gi, body.project, pdir)
        return {"pages": len(plan.pages), "unmatched": len(plan.unmatched), "plan": gaps.describe_plan(plan)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/v1/runtimes")
def runtimes_list(_: None = Depends(_require_token)) -> Dict[str, Any]:
    return {"runtimes": [
        {
            "name": info.name,
            "aliases": info.aliases,
            "description": info.description,
            "available": info.available,
            "executes_in_process": info.executes_in_process,
        }
        for info in runtimes.runtime_status()
    ]}


@app.post("/v1/runtimes/test")
def runtimes_test(_: None = Depends(_require_token)) -> Dict[str, Any]:
    rt = runtimes.get_runtime("python")
    analysis = rt.make_analyzer().analyze("# Test Page\n\nUse clear factual sentences with numbers and sources.", title="Test Page")
    return {"runtime": "python", "ok": True, "sample_features": analysis.scores}


# ------------------------------ Monitoring --------------------------------- #

@app.post("/v1/monitoring/bootstrap")
def monitoring_bootstrap(body: MonitoringActionRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    home = _workspace_home(body.workspace_id)
    result = workspace.bootstrap(home=home)
    if body.charter:
        (home / "domains" / "charter.md").write_text(body.charter, encoding="utf-8")
    if body.config:
        errors = workspace.validate_project_config(body.config)
        if errors:
            raise HTTPException(status_code=400, detail=errors)
        (home / workspace.CONFIG_NAME).write_text(
            "\n".join(f"{k}: {json.dumps(v) if isinstance(v, (dict, list)) else v}" for k, v in body.config.items()) + "\n",
            encoding="utf-8",
        )
    return result


@app.post("/v1/monitoring/doctor")
def monitoring_doctor(body: MonitoringActionRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    home = _workspace_home(body.workspace_id)
    problems, warnings, facts = loop.diagnose(home)
    violations, artifacts, domains = substrate_lint.lint(home)
    return {"problems": problems, "warnings": warnings, "facts": facts,
            "lint": {"violations": violations, "artifacts": artifacts, "domains": domains}}


@app.post("/v1/monitoring/decide")
def monitoring_decide(body: MonitoringActionRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    home = _workspace_home(body.workspace_id)
    project = workspace.load_project_config(home)
    if project is None:
        raise HTTPException(status_code=400, detail="project.yaml has not been configured")
    action = decide.rank_action(home, project)
    if body.dry_run:
        return {"action": action, "applied": False, "dry_run": True}
    outcome = decide.apply_decision(home, project, action)
    return {"action": action, "applied": outcome, "dry_run": False}


@app.post("/v1/monitoring/mark")
def monitoring_mark(body: MonitoringActionRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    if not body.ledger_id or not body.status:
        raise HTTPException(status_code=400, detail="ledger_id and status are required")
    home = _workspace_home(body.workspace_id)
    try:
        return decide.mark_row(home, body.ledger_id, body.status, note=body.note)
    except decide.LedgerError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/v1/monitoring/ledger")
def monitoring_ledger(body: MonitoringActionRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    home = _workspace_home(body.workspace_id)
    path = decide.ledger_path(home)
    rows = decide.read_jsonl(path) if path.is_file() else []
    return {"rows": decide.ledger_state(rows)}


@app.post("/v1/monitoring/log")
def monitoring_log(body: MonitoringActionRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    home = _workspace_home(body.workspace_id)
    p = home / workspace.LOG_NAME
    return {"log": p.read_text(encoding="utf-8").splitlines()[-100:] if p.is_file() else []}


# ------------------------------- Collectors -------------------------------- #

@app.post("/v1/collectors/run")
def collectors_run(body: CollectorRunRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    home = _workspace_home(body.workspace_id)
    workspace.bootstrap(home=home)
    fixture = (_FIXTURES / body.fixture).resolve() if body.fixture else None
    if fixture and (_FIXTURES.resolve() not in fixture.parents and fixture != _FIXTURES.resolve()):
        raise HTTPException(status_code=400, detail="Invalid fixture path")
    try:
        with _provider_env(body.keys):
            if body.collector == "serp":
                return serp.collect(queries=body.queries, target_domain=body.target_domain, home=home,
                                    fixture=fixture, budget=body.budget, engine=body.engine)
            if body.collector == "page":
                return page.collect(urls=body.urls, home=home, fixture=fixture, budget=body.budget)
            if body.collector == "ai_overview":
                return ai_overview.collect(queries=body.queries, target_domain=body.target_domain,
                                           home=home, fixture=fixture, budget=body.budget)
            raise HTTPException(status_code=400, detail="Unknown collector; use serp, page or ai_overview")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/v1/collectors/observations")
def collectors_observations(body: MonitoringActionRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    home = _workspace_home(body.workspace_id)
    streams = sorted((home / "data").glob("*/*.jsonl")) if (home / "data").is_dir() else []
    observations: List[Dict[str, Any]] = []
    for s in streams:
        rows = [json.loads(l) for l in s.read_text(encoding="utf-8").splitlines() if l.strip()]
        observations.extend(rows[-25:])
    return {"streams": [str(s.relative_to(home)) for s in streams], "observations": observations[-200:]}


# -------------------------------- Reports --------------------------------- #

@app.post("/v1/reports/generate")
def reports_generate(body: ReportRequest, _: None = Depends(_require_token)) -> Dict[str, Any]:
    import base64
    try:
        data = report_builder.build_report_bytes(body.report, body.fmt, branding=body.branding)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {
        "format": body.fmt,
        "content_type": report_builder.CONTENT_TYPES.get(body.fmt, "application/octet-stream"),
        "content_base64": base64.b64encode(data).decode("ascii"),
        "size_bytes": len(data),
    }


# Upstream geo_eval is imported lazily in endpoints to keep startup fast
import geo_eval  # noqa: E402
