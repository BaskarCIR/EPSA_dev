"""Pure helpers for FCM token list merging (no Firebase imports)."""

from __future__ import annotations

import hashlib
from typing import List, Optional, Sequence

MAX_FCM_TOKENS = 25


def sha256_hex_fingerprint_for_fcm_token(token: str) -> str:
    """
    SHA-256 hex digest of the token UTF-8 bytes.
    Must match the browser implementation in fcmRegistrationFingerprint.ts (fingerprintFromToken).
    """
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def normalize_client_fcm_fingerprint_hex(fingerprint_hex: str) -> Optional[str]:
    """64 lowercase hex chars or None if invalid (same rules as notify_fcm_fingerprint on reports)."""
    fp = (fingerprint_hex or "").strip().lower()
    if len(fp) != 64 or any(c not in "0123456789abcdef" for c in fp):
        return None
    return fp


def is_fingerprint_in_token_list(tokens: Sequence[str], fingerprint_hex: str) -> bool:
    """True if any stored token's digest matches the client-reported fingerprint."""
    fp = normalize_client_fcm_fingerprint_hex(fingerprint_hex)
    if fp is None:
        return False
    for t in tokens:
        if t and sha256_hex_fingerprint_for_fcm_token(str(t)) == fp:
            return True
    return False


def merge_fcm_tokens(existing: Sequence[str], new_token: str, max_tokens: int = MAX_FCM_TOKENS) -> List[str]:
    """Dedupe by prepending new token, cap list length (drops oldest)."""
    if not new_token or not new_token.strip():
        return list(existing)[:max_tokens]
    cleaned = [t for t in existing if t and t != new_token]
    merged = [new_token.strip()] + cleaned
    return merged[:max_tokens]
