"""Claude-written report text, grounded in the report's own data.

Two pieces, both produced once at the end of report generation and stored as the
``ai_report_insights`` section:

- the Project Overview that opens the Executive Summary,
  written the way the manual DDRs open; the existing executive summary content follows
  it unchanged;
- the Observations & Recommendations, rewritten from the template bullets the PDF
  already builds from the section data, one observation per bullet, same order.

Everything is optional: without CLAUDE_API_KEY, or when the call fails or returns
something unusable, the report keeps its template text.
"""

from __future__ import annotations

import html
import json
import logging
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from sqlalchemy import text

from app.core.config import settings

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "claude-haiku-5-5"
MAX_OUTPUT_TOKENS = 16_000
# A full report (~35 observations plus the overview) takes a while to write; the call streams,
# so a long timeout is safe. One retry: a second full attempt is the most a report should wait.
TIMEOUT_S = 600.0

PROJECT_TYPE_LABELS = {"solar": "Solar PV", "bess": "Battery Energy Storage System (BESS)", "datacenter": "Data Center"}

# Prompts live in app/prompts/report_insights/; kept short, since the numbered observations
# already carry every fact and no section data is sent.
PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts" / "report_insights"
SYSTEM_PROMPT = (PROMPTS_DIR / "system.md").read_text(encoding="utf-8").strip()
INSTRUCTIONS = (PROMPTS_DIR / "instructions.md").read_text(encoding="utf-8").strip()

TOOL = {
    "name": "write_report_text",
    "description": "Return the project overview and the rewritten observations.",
    "input_schema": {
        "type": "object",
        "properties": {
            "project_overview": {
                "type": "array", "items": {"type": "string"},
                "description": "1-2 paragraphs.",
            },
            "observations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"index": {"type": "integer"}, "text": {"type": "string"}},
                    "required": ["index", "text"],
                },
                "description": "One per input item; index is its number.",
            },
        },
        "required": ["project_overview", "observations"],
    },
}


def is_configured() -> bool:
    return bool(getattr(settings, "CLAUDE_API_KEY", None))


def _positive(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def _fmt_figure(value: float) -> str:
    return f"{value:,.2f}".rstrip("0").rstrip(".")


def design_facts(report_request: Any = None) -> Optional[str]:
    """The preliminary design figures for the overview: PV DC/AC capacity, annual energy, BESS sizing."""
    pv = energy = bess = None
    for section in getattr(report_request, "sections", None) or []:
        pv = pv or getattr(section, "pvSystemData", None)
        energy = energy or getattr(section, "energyYieldData", None)
        bess = bess or getattr(section, "batterySizingData", None)
    parts = []
    dc, ac = _positive(getattr(pv, "dc_capacity_mw", None)), _positive(getattr(pv, "ac_capacity_mw", None))
    if dc and ac:
        parts.append(f"preliminary PV design {_fmt_figure(dc)} MWdc / {_fmt_figure(ac)} MWac")
    mwh = _positive(getattr(energy, "annual_energy_yield_mwh", None))
    if mwh:
        parts.append(f"preliminary PV annual generation {_fmt_figure(mwh)} MWh")
    if isinstance(bess, dict):
        power, stored = _positive(bess.get("energy_requirement_mw")), _positive(bess.get("energy_backup_mwh"))
        if stored:
            sizing = f"{_fmt_figure(power)} MW / {_fmt_figure(stored)} MWh" if power else f"{_fmt_figure(stored)} MWh"
            parts.append(f"preliminary BESS sizing {sizing}")
    return "; ".join(parts) or None


def ahj_fact(report_request: Any = None) -> Optional[str]:
    """Whether the site lies within an AHJ (the zoning section's lookup); the overview names no AHJ."""
    for section in getattr(report_request, "sections", None) or []:
        ahj = getattr(section, "ahjInfo", None)
        if getattr(ahj, "name", None):
            within = getattr(ahj, "source", None) == "ahj_layer"
            return "the site lies within an AHJ" if within else "the site does not lie within any AHJ"
    return None


def build_report_facts(results: dict[str, Any], *, project_name: Optional[str], county: Optional[str],
                       state_code: Optional[str], project_types: list[str],
                       report_request: Any = None) -> dict[str, Any]:
    """The project line sent with the observations (`results` is unused: the bullets carry the findings)."""
    return {
        "name": project_name,
        "technologies": [PROJECT_TYPE_LABELS.get(t, t) for t in project_types],
        "county": county,
        "state": state_code,
        "design": design_facts(report_request),
        "ahj": ahj_fact(report_request),
    }


_TAG = re.compile(r"&lt;(/?)b&gt;", re.I)
# The PDF bolds with the house font rather than <b>; Claude sees and writes plain <b>.
PDF_BOLD = "<font name='AvenirNext-Bold'>{}</font>"
_PDF_BOLD = re.compile(r"<font name='AvenirNext-Bold'>(.*?)</font>", re.S)
_OTHER_TAGS = re.compile(r"<(?!/?b>)[^>]+>")


def to_plain_bold(text: str) -> str:
    """PDF bullet markup to plain text with <b> only."""
    return _OTHER_TAGS.sub("", _PDF_BOLD.sub(lambda m: f"<b>{m.group(1)}</b>", str(text or "")))


def to_pdf_bold(text: str) -> str:
    """<b> markup to the PDF's bold font."""
    return re.sub(r"<b>(.*?)</b>", lambda m: PDF_BOLD.format(m.group(1)), str(text or ""), flags=re.S)


def pdf_ready(insights: dict[str, Any], template_observations: list[str]) -> dict[str, Any]:
    """The Claude text in PDF markup, plus the template bullets it was written from.

    Stored with the report at generation; the export prints these as they are.
    """
    return {
        "project_overview_pdf": [to_pdf_bold(p) for p in insights.get("project_overview") or []],
        "observations_pdf": [to_pdf_bold(o) for o in insights.get("observations") or []],
        "template_observations": list(template_observations),
    }


def sanitize(text: str) -> str:
    """Escape everything, then allow <b>/</b> back (ReportLab and the web view both render them)."""
    return _TAG.sub(lambda m: f"<{m.group(1)}b>", html.escape(str(text or "").strip(), quote=False))


def _client():
    import anthropic

    return anthropic.Anthropic(api_key=settings.CLAUDE_API_KEY, timeout=TIMEOUT_S, max_retries=1)


def generate_report_insights(facts: dict[str, Any], template_observations: list[str]
                             ) -> tuple[Optional[dict[str, Any]], Optional[dict[str, Any]]]:
    """Ask Claude for the project overview and the rewritten observations.

    Returns (insights, usage). insights is None when unavailable or unusable; usage is None only
    when no call was made (no key), otherwise it records the call for the manifest and epsa_ai_usage.
    """
    if not is_configured():
        return None, None
    numbered = "\n".join(f"{i}. {b}" for i, b in enumerate(template_observations, 1))
    project = ", ".join(str(v) for v in (facts.get("name"), " + ".join(facts.get("technologies") or []),
                                         facts.get("county"), facts.get("state")) if v)
    design = f"\nPreliminary design: {facts['design']}" if facts.get("design") else ""
    design += f"\nAHJ: {facts['ahj']}" if facts.get("ahj") else ""
    user = f"{INSTRUCTIONS}\n\nProject: {project}{design}\n\n{numbered}"
    model = getattr(settings, "CLAUDE_MODEL", None) or DEFAULT_MODEL
    usage: dict[str, Any] = {"feature": "report_insights", "provider": "anthropic", "model": model,
                             "status": "error", "input_tokens": 0, "output_tokens": 0,
                             "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0}
    started = time.monotonic()
    try:
        # Streamed: a non-streamed request this long hits HTTP timeouts before Claude finishes.
        with _client().messages.stream(
            model=model,
            max_tokens=MAX_OUTPUT_TOKENS,
            system=SYSTEM_PROMPT,
            tools=[TOOL],
            # Auto, so the model can think before the call; the instructions name the tool.
            tool_choice={"type": "auto"},
            # Low effort: little thinking (it bills as output) for a rewrite of given facts.
            output_config={"effort": "low"},
            messages=[{"role": "user", "content": user}],
        ) as stream:
            response = stream.get_final_message()
    except Exception as exc:
        logger.warning("Claude report text unavailable: %s", exc)
        usage.update(latency_ms=round((time.monotonic() - started) * 1000), error_code=type(exc).__name__)
        return None, usage
    usage["latency_ms"] = round((time.monotonic() - started) * 1000)
    usage["request_id"] = getattr(response, "_request_id", None) or getattr(response, "id", None)
    tokens = getattr(response, "usage", None)
    for key in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"):
        usage[key] = int(getattr(tokens, key, 0) or 0)
    if getattr(response, "stop_reason", None) == "refusal":
        logger.warning("Claude declined the report text request; keeping the template text")
        usage["status"] = "rejected"
        usage["error_code"] = "refusal"
        return None, usage
    if getattr(response, "stop_reason", None) == "max_tokens":
        logger.warning("Claude report text hit max_tokens (%d); missing observations use the template", MAX_OUTPUT_TOKENS)
    payload = next((b.input for b in response.content if getattr(b, "type", None) == "tool_use"), None)
    insights = parse_insights(payload, template_observations, model)
    usage["status"] = "ok" if insights else "rejected"
    if insights:
        insights["usage"] = {k: usage[k] for k in ("model", "input_tokens", "output_tokens",
                                                    "cache_creation_input_tokens", "cache_read_input_tokens",
                                                    "latency_ms")}
    return insights, usage


# Claude must rewrite at least this share of the observations, or its rewrite is not used.
MIN_OBSERVATION_COVERAGE = 0.8


def parse_insights(payload: Any, template_observations: list[str], model: str) -> Optional[dict[str, Any]]:
    """Validate the tool output.

    Observations are matched to the template by index; any Claude left out keep the template text,
    unless it left out so many that the rewrite is not worth using.
    """
    if not isinstance(payload, dict):
        return None
    overview = [sanitize(p) for p in payload.get("project_overview") or [] if str(p).strip()]
    by_index: dict[int, str] = {}
    for item in payload.get("observations") or []:
        if isinstance(item, dict) and isinstance(item.get("index"), int) and str(item.get("text") or "").strip():
            by_index.setdefault(item["index"], sanitize(item["text"]))
    expected = len(template_observations)
    covered = sum(1 for i in range(1, expected + 1) if i in by_index)
    observations: list[str] = []
    if expected and covered / expected >= MIN_OBSERVATION_COVERAGE:
        observations = [by_index.get(i, template_observations[i - 1]) for i in range(1, expected + 1)]
        if covered < expected:
            logger.warning("Claude rewrote %d of %d observations; the rest keep the template text", covered, expected)
    elif expected:
        logger.warning("Claude rewrote only %d of %d observations; keeping the template text", covered, expected)
    if not overview and not observations:
        return None
    return {
        "project_overview": overview,
        "observations": observations,
        "model": model,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def usage_cost_usd(conn, usage: dict[str, Any]) -> Optional[float]:
    """Cost of one call from epsa_ai_model_pricing (None without a price row)."""
    row = conn.execute(text("""
        SELECT input_usd_per_mtok, output_usd_per_mtok, cache_write_usd_per_mtok, cache_read_usd_per_mtok
        FROM epsa_ai_model_pricing
        WHERE provider = :provider AND model = :model AND effective_from <= CURRENT_DATE
        ORDER BY effective_from DESC LIMIT 1
    """), {"provider": usage["provider"], "model": usage["model"]}).first()
    if not row:
        return None
    inp, out, cw, cr = (float(v) if v is not None else None for v in row)
    return round((usage["input_tokens"] * inp + usage["output_tokens"] * out
                  + usage["cache_creation_input_tokens"] * (cw if cw is not None else inp)
                  + usage["cache_read_input_tokens"] * (cr if cr is not None else inp)) / 1_000_000, 6)


def record_usage(usage: Optional[dict[str, Any]], **context: Any) -> Optional[dict[str, Any]]:
    """Insert one epsa_ai_usage row (best effort) and return the usage with its cost.

    context: organization_id, user_id, project_id, report_job_id, project_type, metadata.
    Never raises: a missing table or a database error only logs.
    """
    if not usage:
        return None
    from app.core.database import SessionLocal

    record = dict(usage)
    db = SessionLocal()
    try:
        try:
            record["cost_usd"] = usage_cost_usd(db, usage)
        except Exception:
            db.rollback()
            record["cost_usd"] = None
        db.execute(text("""
            INSERT INTO epsa_ai_usage (organization_id, user_id, project_id, report_job_id, project_type, feature,
                provider, model, request_id, status, error_code, latency_ms, input_tokens, output_tokens,
                cache_creation_input_tokens, cache_read_input_tokens, cost_usd, metadata)
            VALUES (:organization_id, :user_id, :project_id, CAST(:report_job_id AS uuid), :project_type, :feature,
                :provider, :model, :request_id, :status, :error_code, :latency_ms, :input_tokens, :output_tokens,
                :cache_creation_input_tokens, :cache_read_input_tokens, :cost_usd, CAST(:metadata AS jsonb))
        """), {
            "organization_id": context.get("organization_id"), "user_id": context.get("user_id"),
            "project_id": context.get("project_id"), "report_job_id": context.get("report_job_id"),
            "project_type": context.get("project_type"), "feature": record.get("feature"),
            "provider": record.get("provider"), "model": record.get("model"),
            "request_id": record.get("request_id"), "status": record.get("status"),
            "error_code": record.get("error_code"), "latency_ms": record.get("latency_ms"),
            "input_tokens": record["input_tokens"], "output_tokens": record["output_tokens"],
            "cache_creation_input_tokens": record["cache_creation_input_tokens"],
            "cache_read_input_tokens": record["cache_read_input_tokens"], "cost_usd": record["cost_usd"],
            "metadata": json.dumps(context.get("metadata") or {}),
        })
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("AI usage not recorded (run backend/scripts/create_ai_usage_tables.sql?): %s", exc)
    finally:
        db.close()
    return record


def template_observations(report_request) -> list[str]:
    """The Observations & Recommendations bullets the PDF builds from the section data."""
    from app.api.v1.endpoints.pdf.pdf_numbering_manager import DocumentStateManager
    from app.api.v1.endpoints.pdf.pdf_observations_recommendations_processor import (
        ObservationsRecommendationsProcessor,
    )
    from app.api.v1.endpoints.pdf.pdf_styles import create_pdf_styles

    processor = ObservationsRecommendationsProcessor(DocumentStateManager(), create_pdf_styles())
    processor.use_ai_observations = False
    processor.process_section(report_request)
    return [to_plain_bold(b) for b in processor.template_bullets]
