"""Worker tests: import report_generator lazily so API routers stay real."""

import pytest


@pytest.fixture(scope="module")
def report_generator():
    """
    Import the worker module at test time (not collection time).

    Avoids sys.modules stubs that would replace app.api.v1.endpoints.full_report_data
    and break /full-report-data/cache/* routes in other unit tests.
    """
    pytest.importorskip("geopandas")
    from app.workers import report_generator as mod

    return mod
