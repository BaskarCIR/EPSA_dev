"""Unit tests for Redis job queue helpers."""

from unittest.mock import MagicMock, patch

from app.services import job_queue_service as jq


def test_invalid_notify_fingerprint_is_ignored():
    assert jq.set_report_job_notify_fingerprint("job-1", "not-hex") is True


def test_valid_notify_fingerprint_stored_in_redis():
    fp = "a" * 64
    mock_client = MagicMock()
    with patch.object(jq, "_get_redis_client", return_value=mock_client):
        assert jq.set_report_job_notify_fingerprint("job-2", fp) is True
    mock_client.set.assert_called_once()
    key_arg, value_arg = mock_client.set.call_args[0]
    assert "job-2" in key_arg
    assert value_arg == fp


def test_enqueue_report_job_pushes_to_queue():
    mock_client = MagicMock()
    with patch.object(jq, "_get_redis_client", return_value=mock_client):
        assert jq.enqueue_report_job("uuid-job") is True
    pipe = mock_client.pipeline.return_value
    pipe.lpush.assert_called_with(jq.REPORT_JOBS_QUEUE, "uuid-job")
    pipe.hsetnx.assert_any_call("report_jobs:job:uuid-job", "attempts", 0)


def test_enqueue_fails_cleanly_without_redis():
    with patch.object(jq, "_get_redis_client", return_value=None):
        assert jq.enqueue_export_job("uuid-export") is False
