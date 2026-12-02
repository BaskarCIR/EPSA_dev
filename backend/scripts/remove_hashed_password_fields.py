"""
Remove leftover password-hash fields from Firestore user documents (issue #146).

Passwords live in Firebase Auth. Legacy migrated accounts and the VAPT seed
accounts still carry a `hashedPassword` (or `hashed_password`) field in their
`users` document, which the app no longer reads or writes. This script lists
those documents and, only with --apply, deletes the fields.

The listed accounts had their hash exposed by the users-collection leak; force
a password reset for them after running this.

Usage (from backend/):
    python -m scripts.remove_hashed_password_fields            # dry run: list only
    python -m scripts.remove_hashed_password_fields --apply    # delete the fields
"""
import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from firebase_admin import firestore  # noqa: E402

HASH_FIELDS = ("hashedPassword", "hashed_password")


def find_users_with_password_hash(db):
    """Return [(doc_id, email, [fields present])] for users carrying a hash field."""
    found = []
    for snap in db.collection("users").stream():
        data = snap.to_dict() or {}
        present = [field for field in HASH_FIELDS if field in data]
        if present:
            found.append((snap.id, data.get("email") or "", present))
    return found


def remove_password_hash_fields(db, affected):
    """Delete the hash fields from each affected users document."""
    for doc_id, _email, fields in affected:
        db.collection("users").document(doc_id).update({field: firestore.DELETE_FIELD for field in fields})


def _init_firestore():
    import firebase_admin
    from dotenv import load_dotenv
    from firebase_admin import credentials, initialize_app

    load_dotenv()
    from app.core.config import settings

    try:
        firebase_admin.get_app()
    except ValueError:
        path = settings.FIREBASE_CREDENTIALS_PATH
        if not path or not os.path.exists(path):
            raise SystemExit("FIREBASE_CREDENTIALS_PATH must point to the Firebase service account JSON.")
        initialize_app(credentials.Certificate(path))
    return firestore.client()


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="delete the fields (default: dry run)")
    args = parser.parse_args(argv)

    db = _init_firestore()
    affected = find_users_with_password_hash(db)
    for doc_id, email, fields in affected:
        print(f"{doc_id}\t{email}\t{','.join(fields)}")
    print(f"{len(affected)} user document(s) carry a password hash.")

    if not affected:
        return 0
    if not args.apply:
        print("Dry run: nothing changed. Re-run with --apply to delete the fields.")
        return 0

    remove_password_hash_fields(db, affected)
    print(f"Deleted the password-hash fields from {len(affected)} document(s). "
          "Force a password reset for these accounts.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
