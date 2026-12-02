"""The route registry must match the app exactly, and each route's declared
kind must agree with the dependencies it actually has.

A new endpoint fails here until it is classified in route_registry.py; an
OWNER_SCOPED one also needs a cross-user case in owner_cases.py.
"""
import pytest

from authz.route_registry import (
    ADMIN_ONLY,
    OWNER_SCOPED,
    ROUTES,
    UNAUTHENTICATED_KINDS,
    routes_of_kind,
)

# Reachable without logging in. Editing this list is a security decision —
# get it reviewed. Body-idToken auth routes verify a token themselves.
PINNED_UNAUTHENTICATED = {
    ("GET", "/"),
    ("GET", "/api/v1/health/"),
    ("POST", "/api/v1/auth/register"),
    ("POST", "/api/v1/auth/sync-email-verification"),
    ("POST", "/api/v1/auth/phone-send-verification"),
    ("POST", "/api/v1/auth/phone-verify"),
    ("POST", "/api/v1/auth/google"),
    ("POST", "/api/v1/auth/microsoft"),
    ("POST", "/api/v1/auth/details"),
    ("POST", "/api/v1/contact/submit"),
    ("GET", "/api/v1/plans/plans"),
    ("GET", "/api/v1/plans/plans/{plan_id}"),
    ("POST", "/api/v1/stripe/webhook"),
    ("GET", "/api/v1/reports/file/{token}"),
}

# /api/v1/admin/* is superadmin-only except these, which scope org admins to
# their own organization inside the handler.
ADMIN_PREFIX_EXCEPTIONS = {
    ("GET", "/api/v1/admin/users"),
    ("GET", "/api/v1/admin/users/{user_id}"),
}


def _app_routes():
    pytest.importorskip("geopandas")
    pytest.importorskip("twilio")
    from fastapi.routing import APIRoute, iter_route_contexts

    from app.main import app

    # FastAPI keeps included routers nested rather than copying their routes into
    # app.routes; iter_route_contexts walks them with prefixes and router-level
    # dependencies applied.
    found = {}
    for route in iter_route_contexts(app.routes):
        if isinstance(route.original_route, APIRoute):
            for method in route.methods:
                found[(method, route.path)] = route
    return found


def _dependency_names(route):
    names = set()

    def walk(dependant):
        for sub in dependant.dependencies:
            names.add(getattr(sub.call, "__name__", type(sub.call).__name__))
            walk(sub)

    walk(route.dependant)
    return names


def test_registry_lists_exactly_the_app_routes():
    app_routes = set(_app_routes())
    registered = set(ROUTES)
    unregistered = sorted(app_routes - registered)
    stale = sorted(registered - app_routes)
    assert not unregistered, (
        "New routes must be classified in tests/unit/api/authz/route_registry.py "
        f"(and OWNER_SCOPED ones need a case in owner_cases.py): {unregistered}"
    )
    assert not stale, f"route_registry.py lists routes the app no longer has: {stale}"


def test_unauthenticated_routes_are_pinned():
    declared = {key for key, (kind, _) in ROUTES.items() if kind in UNAUTHENTICATED_KINDS}
    assert declared == PINNED_UNAUTHENTICATED


def test_authenticated_routes_require_a_logged_in_user():
    routes = _app_routes()
    missing = sorted(
        key for key, (kind, _) in ROUTES.items()
        if kind not in UNAUTHENTICATED_KINDS and "get_current_user" not in _dependency_names(routes[key])
    )
    assert not missing, f"Routes that should require a login but don't depend on get_current_user: {missing}"


def test_admin_only_routes_depend_on_check_superadmin():
    routes = _app_routes()
    missing = sorted(key for key in routes_of_kind(ADMIN_ONLY) if "check_superadmin" not in _dependency_names(routes[key]))
    assert not missing, f"ADMIN_ONLY routes without check_superadmin: {missing}"


def test_superadmin_dependency_only_on_admin_routes():
    """A route guarded by check_superadmin but registered as something else is
    a sign the registry is wrong (or a route got the wrong guard)."""
    routes = _app_routes()
    odd = sorted(
        key for key, route in routes.items()
        if "check_superadmin" in _dependency_names(route) and ROUTES.get(key, (None,))[0] != ADMIN_ONLY
    )
    assert not odd, f"check_superadmin routes not registered as ADMIN_ONLY: {odd}"


def test_admin_paths_are_admin_only():
    wrong = sorted(
        key for key, (kind, _) in ROUTES.items()
        if key[1].startswith("/api/v1/admin") and key not in ADMIN_PREFIX_EXCEPTIONS and kind != ADMIN_ONLY
    )
    assert not wrong, f"/api/v1/admin routes must be ADMIN_ONLY: {wrong}"


def test_every_owner_scoped_route_has_a_cross_user_case():
    from authz.owner_cases import CASES

    covered = {case.route for case in CASES}
    missing = sorted(set(routes_of_kind(OWNER_SCOPED)) - covered)
    unknown = sorted(covered - set(routes_of_kind(OWNER_SCOPED)))
    assert not missing, f"OWNER_SCOPED routes without a cross-user case in owner_cases.py: {missing}"
    assert not unknown, f"owner_cases.py has cases for routes not registered as OWNER_SCOPED: {unknown}"
