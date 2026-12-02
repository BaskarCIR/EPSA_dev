"""The project's report list hides failed/cancelled jobs that a retry re-ran; the database keeps them."""

from types import SimpleNamespace

from app.api.v1.endpoints.reports import _without_retried


def _job(job_id, status, name="Site A", sections=("executive_summary", "topography"), project_type="solar"):
    return SimpleNamespace(id=job_id, status=status, report_name=name, project_type=project_type,
                           selected_sections=list(sections))


def test_retried_failure_is_replaced_by_the_new_report():
    jobs = [_job("new", "completed"), _job("old", "failed", sections=("topography", "executive_summary"))]
    assert [j.id for j in _without_retried(jobs)] == ["new"]


def test_only_the_latest_of_repeated_failures_keeps_its_row():
    jobs = [_job("third", "processing"), _job("second", "cancelled"), _job("first", "failed")]
    assert [j.id for j in _without_retried(jobs)] == ["third"]
    assert [j.id for j in _without_retried(jobs[1:])] == ["second"]


def test_unrelated_and_completed_rows_stay():
    jobs = [_job("a", "completed"), _job("b", "failed", name="Site B"), _job("c", "completed"),
            _job("d", "failed", sections=("zoning",))]
    assert [j.id for j in _without_retried(jobs)] == ["a", "b", "c", "d"]
