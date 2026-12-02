"""Shared helpers for PDF processor unit tests."""

from __future__ import annotations

from typing import Any, List

import pytest
from reportlab.platypus.flowables import Flowable
from reportlab.platypus.paragraph import Paragraph


def make_styles() -> dict[str, Any]:
    pytest.importorskip("plotly")
    from app.api.v1.endpoints.pdf.pdf_styles import create_pdf_styles

    return create_pdf_styles()


def make_state_manager():
    pytest.importorskip("plotly")
    from app.api.v1.endpoints.pdf.pdf_numbering_manager import DocumentStateManager

    return DocumentStateManager()


def paragraph_blob(flowables: List[Flowable]) -> str:
    texts = []
    for item in flowables:
        if isinstance(item, Paragraph):
            try:
                texts.append(item.getPlainText())
            except Exception:
                pass
    return "\n".join(texts)


def assert_empty_section_renders(processor, section, *, required_substrings: List[str] | None = None):
    """Processor must not raise and should return flowables for empty-state sections."""
    flowables = processor.process_section(section)
    assert flowables, "Expected non-empty flowables for empty-state section"
    if required_substrings:
        blob = paragraph_blob(flowables)
        for needle in required_substrings:
            assert needle in blob, f"Expected {needle!r} in rendered text"
