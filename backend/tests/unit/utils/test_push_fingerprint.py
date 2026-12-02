"""Unit tests for fingerprint vs token list helpers (no Firebase)."""

from app.utils.push_token_utils import (
    is_fingerprint_in_token_list,
    normalize_client_fcm_fingerprint_hex,
    sha256_hex_fingerprint_for_fcm_token,
)


def test_matches_stored_token():
    token = "my-fcm-registration-token"
    fp = sha256_hex_fingerprint_for_fcm_token(token)
    assert is_fingerprint_in_token_list([token, "other"], fp) is True


def test_fingerprint_not_in_list():
    assert (
        is_fingerprint_in_token_list(
            ["other-token"],
            sha256_hex_fingerprint_for_fcm_token("missing"),
        )
        is False
    )


def test_invalid_fingerprint_length():
    assert is_fingerprint_in_token_list(["x"], "not-64-hex") is False


def test_normalize_accepts_uppercase():
    token = "abc"
    fp = sha256_hex_fingerprint_for_fcm_token(token)
    assert normalize_client_fcm_fingerprint_hex(fp.upper()) == fp


def test_empty_tokens():
    assert is_fingerprint_in_token_list([], "a" * 64) is False
