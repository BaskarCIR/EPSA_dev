"""Unit tests for FCM token merge helper."""

from app.utils.push_token_utils import MAX_FCM_TOKENS, merge_fcm_tokens


def test_prepends_and_dedupes():
    assert merge_fcm_tokens(["a", "b"], "c") == ["c", "a", "b"]


def test_updates_duplicate_to_front():
    assert merge_fcm_tokens(["a", "b"], "b") == ["b", "a"]


def test_respects_max():
    base = [str(i) for i in range(MAX_FCM_TOKENS + 3)]
    out = merge_fcm_tokens(base, "new")
    assert len(out) == MAX_FCM_TOKENS
    assert out[0] == "new"


def test_empty_new_token_returns_capped_existing():
    assert merge_fcm_tokens(["x", "y"], "") == ["x", "y"][:MAX_FCM_TOKENS]
