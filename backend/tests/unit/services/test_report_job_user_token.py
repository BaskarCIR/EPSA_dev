"""The report job keeps its user's JWT in Redis for the worker's GeoServer calls."""

from unittest.mock import MagicMock, patch

from app.services import job_queue_service as q


def test_token_round_trip_expires_with_the_firebase_token():
    store = {}
    client = MagicMock()
    client.set.side_effect = lambda k, v, ex: store.update({k: (v, ex)})
    client.get.side_effect = lambda k: store.get(k, (None,))[0]
    with patch.object(q, "_get_redis_client", return_value=client):
        q.set_report_job_user_token("j1", "Bearer abc")
        assert q.get_report_job_user_token("j1") == "abc"
        assert store["report_job_user_token:j1"][1] == 3600
        q.set_report_job_user_token("j2", None)
    assert "report_job_user_token:j2" not in store
