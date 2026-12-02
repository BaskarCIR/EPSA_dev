"""Authorization helpers for Firebase Storage paths (mirrors Firestore report rules)."""

from app.models.user import User, UserRole
from app.services.fb_db_service import DatabaseService, db as _firestore_db


def _project_grants_access(project, current_user: User) -> bool:
    """Owner, explicit `sharedWith` collaborator, or superadmin may access a project."""
    if current_user.role == UserRole.SUPERADMIN:
        return True
    if not project or not isinstance(project, dict):
        return False
    uid = current_user.userId
    if project.get("userId") == uid or project.get("createdBy") == uid:
        return True
    shared_with = project.get("sharedWith")
    return isinstance(shared_with, list) and uid in shared_with


def user_can_access_project_sync(current_user: User, project_id: str) -> bool:
    """
    Synchronous project-access check for use in sync (non-async) endpoints.

    Mirrors the frontend sharing model (ProjectsPage: `userId` owner + `sharedWith`
    array-contains) and the Storage rules `canReadProject`, so shared collaborators
    are not blocked by an owner-only check like `ReportJob.user_id == userId`.
    """
    if not project_id:
        return False
    if current_user.role == UserRole.SUPERADMIN:
        return True
    try:
        doc = _firestore_db.collection("projects").document(project_id).get()
    except Exception:
        return False
    project = doc.to_dict() if getattr(doc, "exists", False) else None
    return _project_grants_access(project, current_user)


async def user_can_access_project(current_user: User, project_id: str) -> bool:
    """Async variant of :func:`user_can_access_project_sync`."""
    if not project_id:
        return False
    if current_user.role == UserRole.SUPERADMIN:
        return True
    project = await DatabaseService.get_document("projects", project_id)
    return _project_grants_access(project, current_user)


def _raise_unless_project_access(project, current_user: User) -> None:
    from fastapi import HTTPException

    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if not _project_grants_access(project, current_user):
        raise HTTPException(status_code=403, detail="Access denied")


async def require_project_access(current_user: User, project_id: str) -> None:
    """Raise 404 if the project does not exist, 403 if the caller may not access it.

    For routes that read or write ``projects/{project_id}`` through the Admin SDK,
    which bypasses the Firestore security rules.
    """
    project = await DatabaseService.get_document("projects", project_id) if project_id else None
    _raise_unless_project_access(project, current_user)


def require_project_access_sync(current_user: User, project_id: str) -> None:
    """Synchronous variant of :func:`require_project_access` for sync endpoints."""
    project = None
    if project_id:
        doc = _firestore_db.collection("projects").document(project_id).get()
        project = doc.to_dict() if getattr(doc, "exists", False) else None
    _raise_unless_project_access(project, current_user)


async def can_read_legacy_report_file(current_user: User, filename: str) -> bool:
    """Owner, same-org member, or superadmin may access legacy reports/{filename}."""
    if current_user.role == UserRole.SUPERADMIN:
        return True

    reports = await DatabaseService.query_documents("reports", [("filename", "==", filename)])
    if not reports:
        return False

    org_id = current_user.organizationId or ""
    uid = current_user.userId
    for report in reports:
        if report.get("createdBy") == uid:
            return True
        if org_id and report.get("organizationId") == org_id:
            return True
    return False
