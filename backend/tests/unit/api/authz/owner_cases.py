"""Cross-user cases: one per OWNER_SCOPED route in route_registry.py.

Each case describes user B (org-b) asking for user A's (org-a) resource. The
test (test_authz_owner_scoped.py) asserts B is refused, that nothing past the
ownership check ran ("tripwires" — the first service call a handler makes once
it has decided to act), and that none of A's documents were written. Where it
can, it also runs the owner positive control so a refusal can't come from
broken seeding instead of an ownership check.

``known_gap`` marks routes that are vulnerable on this branch. They are
strict xfails: they keep the build green today, and the moment a fix lands the
test XPASSes, fails the build, and the marker must be removed — so a fixed
route can't silently regress later.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Optional

from authz.conftest import EXPORT_A, JOB_A

V1 = "/api/v1"
J, E = str(JOB_A), str(EXPORT_A)

BOUNDARY = {"type": "FeatureCollection", "features": [{
    "type": "Feature", "properties": {},
    "geometry": {"type": "Polygon", "coordinates": [[[-90, 40], [-89.99, 40], [-89.99, 40.01], [-90, 40]]]},
}]}

# User A's documents. B's request must not write any of them.
A_DOCS = [("projects", "proj-a"), ("reports", "rep-a"), ("transactions", "tx-a"), ("subscriptions", "sub-a"),
          ("wallets", "org-a"), ("organizations", "org-a"), ("users", "uid-a")]

# Stripe endpoint service singletons; any call on them means the handler acted.
STRIPE_SERVICES = [f"app.api.v1.endpoints.stripe.{name}" for name in
                   ("stripe_service", "transaction_service", "wallet_service", "subscription_service")]


@dataclass
class Case:
    route: tuple[str, str]                      # (METHOD, path template) as in route_registry
    url: str
    body: Any = None
    tripwires: list[str] = field(default_factory=list)   # patch targets that must not run for B
    services: list[str] = field(default_factory=list)    # objects replaced wholesale by a tripwire
    stubs: dict[str, Any] = field(default_factory=dict)  # patch target -> return value
    deny: tuple[int, ...] = (403, 404)
    sse: bool = False                           # refusal arrives as an SSE error event
    setup: Optional[Callable] = None            # fs -> None, before B's request
    owner: Optional[str] = "uid-a"              # positive control caller (None = no control)
    owner_setup: Optional[Callable] = None
    owner_expect: str = "not_denied"            # "ok" (2xx) | "reached" (a tripwire ran) | "not_denied"
    known_gap: Optional[str] = None

    @property
    def id(self) -> str:
        return f"{self.route[0]} {self.route[1]}"


def _role(uid, role):
    def apply(fs):
        fs.store["users"][uid]["role"] = role
    return apply


class _StripeObj(dict):
    __getattr__ = dict.get

    def to_dict(self):
        return dict(self)


def _stripe_obj(**kw):
    return _StripeObj(**kw)


_REPORT_JOB = {"project_id": "proj-a", "selected_sections": ["topography"], "project_type": "solar", "report_name": "x"}

_RB = f"{V1}/report-builder"


def _as_cir(_fs):
    """Treat org-a as Cleantech Industry Resources and drop cached project grants."""
    from app.api.v1.endpoints.report_builder import _ACCESS_CACHE
    from app.core.config import settings

    settings.CIR_ORGANIZATION_ID = "org-a"
    _ACCESS_CACHE.clear()


def _report_builder(route, url, body=None):
    return Case(
        route, url, body=body, setup=_as_cir, owner_setup=_as_cir, deny=(403,), owner="uid-a",
    )


# (route, url, body). Template reads of a built-in are a separate case: the owner gets 200.
_REPORT_BUILDER_CASES = [
    (("POST", f"{_RB}/templates"), f"{_RB}/templates", {"name": "Copy", "from_project_id": "proj-a"}),
    (("PUT", f"{_RB}/templates/{{template_id}}"), f"{_RB}/templates/tmpl-a",
     {"base_version": 1, "name": "Copy", "body": {}}),
    (("DELETE", f"{_RB}/templates/{{template_id}}"), f"{_RB}/templates/tmpl-a", None),
    (("POST", f"{_RB}/templates/{{template_id}}/files"), f"{_RB}/templates/tmpl-a/files", None),
    (("GET", f"{_RB}/templates/{{template_id}}/files/{{file_id}}"), f"{_RB}/templates/tmpl-a/files/file-a", None),
    (("GET", f"{_RB}/projects/{{project_id}}/report"), f"{_RB}/projects/proj-a/report", None),
    (("GET", f"{_RB}/projects/{{project_id}}/reports/{{report_type}}"), f"{_RB}/projects/proj-a/reports/phase1_esa", None),
    (("POST", f"{_RB}/projects/{{project_id}}/report"), f"{_RB}/projects/proj-a/report", None),
    (("POST", f"{_RB}/projects/{{project_id}}/reports/{{report_type}}"), f"{_RB}/projects/proj-a/reports/phase1_esa", None),
    (("PUT", f"{_RB}/projects/{{project_id}}/report"), f"{_RB}/projects/proj-a/report", {"base_version": 1, "document": {}}),
    (("PUT", f"{_RB}/projects/{{project_id}}/reports/{{report_type}}"), f"{_RB}/projects/proj-a/reports/phase1_esa",
     {"base_version": 1, "document": {}}),
    (("PATCH", f"{_RB}/projects/{{project_id}}/report"), f"{_RB}/projects/proj-a/report", {"base_version": 1}),
    (("PATCH", f"{_RB}/projects/{{project_id}}/reports/{{report_type}}"), f"{_RB}/projects/proj-a/reports/phase1_esa",
     {"base_version": 1}),
    (("POST", f"{_RB}/projects/{{project_id}}/files"), f"{_RB}/projects/proj-a/files", None),
    (("GET", f"{_RB}/projects/{{project_id}}/files/{{file_id}}"), f"{_RB}/projects/proj-a/files/file-a", None),
    (("POST", f"{_RB}/projects/{{project_id}}/report/render"), f"{_RB}/projects/proj-a/report/render", {"document": {}}),
    (("POST", f"{_RB}/projects/{{project_id}}/reports/{{report_type}}/render"),
     f"{_RB}/projects/proj-a/reports/phase1_esa/render", {"document": {}}),
]


CASES: list[Case] = [
    # ── report jobs (Postgres) ─────────────────────────────────────────────
    Case(("GET", f"{V1}/reports/jobs"), f"{V1}/reports/jobs?project_id=proj-a", owner_expect="ok"),
    Case(("POST", f"{V1}/reports/jobs/{{job_id}}/cancel"), f"{V1}/reports/jobs/{J}/cancel"),
    Case(("POST", f"{V1}/reports/jobs/{{job_id}}/retry"), f"{V1}/reports/jobs/{J}/retry",
         tripwires=["app.services.wallet_service.wallet_service.get_or_create_wallet"]),
    Case(("GET", f"{V1}/reports/jobs/{{job_id}}/status"), f"{V1}/reports/jobs/{J}/status", owner_expect="ok"),
    Case(("GET", f"{V1}/reports/jobs/{{job_id}}/status/stream"), f"{V1}/reports/jobs/{J}/status/stream",
         sse=True, owner=None),
    Case(("GET", f"{V1}/reports/jobs/{{job_id}}/download"), f"{V1}/reports/jobs/{J}/download?format=pdf",
         services=["app.api.v1.endpoints.reports.storage_service"]),
    Case(("GET", f"{V1}/reports/jobs/{{job_id}}/manifest"), f"{V1}/reports/jobs/{J}/manifest"),
    Case(("GET", f"{V1}/reports/jobs/{{job_id}}/sections/{{section_id}}"), f"{V1}/reports/jobs/{J}/sections/topography"),
    Case(("GET", f"{V1}/reports/jobs/{{job_id}}/report"), f"{V1}/reports/jobs/{J}/report"),
    Case(("POST", f"{V1}/reports/export"), f"{V1}/reports/export", body={"job_id": J, "format": "pdf"},
         tripwires=["app.services.job_queue_service.enqueue_export_job"]),
    Case(("GET", f"{V1}/reports/export/{{export_job_id}}/status/stream"), f"{V1}/reports/export/{E}/status/stream",
         sse=True, owner=None),
    Case(("GET", f"{V1}/reports/download-report/{{filename}}"), f"{V1}/reports/download-report/a_report.pdf",
         services=["app.api.v1.endpoints.reports.storage_service"]),
    Case(("POST", f"{V1}/reports/jobs"), f"{V1}/reports/jobs", body=_REPORT_JOB,
         tripwires=["app.services.wallet_service.wallet_service.get_or_create_wallet",
                    "app.services.wallet_service.wallet_service.deduct_credit",
                    "app.services.job_queue_service.enqueue_report_job"],
         deny=(403,), owner=None),
    Case(("POST", f"{V1}/reports/generate-report"), f"{V1}/reports/generate-report",
         body={"projectNo": "proj-a", "projectName": "A site", "location": "x", "format": "pdf", "sections": []},
         tripwires=["app.api.v1.endpoints.reports.create_pdf_report",
                    "app.api.v1.endpoints.reports.send_shared_report_emails"],
         services=["app.api.v1.endpoints.reports.storage_service"],
         deny=(403,), owner=None),

    # ── geoprocessing ──────────────────────────────────────────────────────
    Case(("POST", f"{V1}/geoprocessing/constraint-map/stream"), f"{V1}/geoprocessing/constraint-map/stream",
         body={"boundary_geojson": BOUNDARY, "project_id": "proj-a"},
         tripwires=["app.api.v1.endpoints.geoprocessing.get_db_connection"],
         deny=(403,), owner=None),
    Case(("POST", f"{V1}/geoprocessing/pv-system-design"), f"{V1}/geoprocessing/pv-system-design",
         body={"project_id": "proj-a"}, deny=(403,), owner=None),
    Case(("POST", f"{V1}/geoprocessing/constraint-map/{{project_id}}/export-kml"),
         f"{V1}/geoprocessing/constraint-map/proj-a/export-kml", deny=(403,), owner=None),
    Case(("GET", f"{V1}/geoprocessing/parcel-search/jobs/{{job_id}}/status"),
         f"{V1}/geoprocessing/parcel-search/jobs/job-a/status",
         stubs={"app.api.v1.endpoints.geoprocessing.parcel_search_job_service.get_meta": {"user_id": "uid-a"}},
         deny=(403,), owner=None),
    Case(("GET", f"{V1}/geoprocessing/parcel-search/jobs/{{job_id}}/stream"),
         f"{V1}/geoprocessing/parcel-search/jobs/job-a/stream",
         stubs={"app.api.v1.endpoints.geoprocessing.parcel_search_job_service.get_meta": {"user_id": "uid-a"}},
         deny=(403,), owner=None),
    Case(("DELETE", f"{V1}/geoprocessing/parcel-search/jobs/{{job_id}}"),
         f"{V1}/geoprocessing/parcel-search/jobs/job-a",
         stubs={"app.api.v1.endpoints.geoprocessing.parcel_search_job_service.get_meta": {"user_id": "uid-a"}},
         tripwires=["app.api.v1.endpoints.geoprocessing.parcel_search_job_service.delete_job"],
         deny=(403,), owner="uid-a", owner_expect="reached"),

    # ── full report / parcels / county sentiment ──────────────────────────
    Case(("POST", f"{V1}/full-report-data/stream"), f"{V1}/full-report-data/stream", body={"project_id": "proj-a"},
         tripwires=["app.services.wallet_service.wallet_service.get_or_create_wallet",
                    "app.services.wallet_service.wallet_service.deduct_credit"],
         deny=(403,), owner=None),
    Case(("DELETE", f"{V1}/full-report-data/cache/{{project_id}}"), f"{V1}/full-report-data/cache/proj-a",
         services=["app.api.v1.endpoints.full_report_data.cache_service"],
         deny=(403,), owner=None),
    Case(("POST", f"{V1}/parcels/parcel-analysis"), f"{V1}/parcels/parcel-analysis",
         # Valid for both shapes: embedded {"request": ...} on this branch, flat
         # once the IDOR fix's wrapper lands (extra keys are ignored), so the
         # fix flips this case to XPASS instead of hiding behind a 422.
         body={"project_id": "proj-a", "geojson": BOUNDARY,
               "request": {"project_id": "proj-a", "geojson": BOUNDARY}},
         tripwires=["app.api.v1.endpoints.parcel_analysis.log_parcel_usage"],
         deny=(403,), owner=None),
    Case(("POST", f"{V1}/county-sentiment"), f"{V1}/county-sentiment", body={"project_id": "proj-a"},
         deny=(403,), owner=None),

    # ── project sharing ────────────────────────────────────────────────────
    Case(("GET", f"{V1}/projects/{{project_id}}/shared-users"), f"{V1}/projects/proj-a/shared-users",
         deny=(403,), owner_expect="ok"),
    Case(("POST", f"{V1}/projects/{{project_id}}/share"), f"{V1}/projects/proj-a/share",
         body={"email": "a2@a.example.com"},
         tripwires=["app.services.email_service.EmailService.send_email_async"],
         deny=(403,), owner_expect="ok"),
    Case(("DELETE", f"{V1}/projects/{{project_id}}/shared-users/{{user_id}}"),
         f"{V1}/projects/proj-a/shared-users/uid-a2", deny=(403,), owner_expect="ok"),

    # ── user directory (org admins scoped to their org) ───────────────────
    Case(("GET", f"{V1}/admin/users"), f"{V1}/admin/users?organizationId=org-a",
         setup=_role("uid-b", "orgAdmin"), deny=(403,),
         owner_setup=_role("uid-a", "orgAdmin"), owner_expect="ok"),
    Case(("GET", f"{V1}/admin/users/{{user_id}}"), f"{V1}/admin/users/uid-a2",
         setup=_role("uid-b", "orgAdmin"), deny=(403, 404),
         owner_setup=_role("uid-a", "orgAdmin"), owner_expect="ok"),

    # ── BESS layout ────────────────────────────────────────────────────────
    Case(("GET", f"{V1}/bess/layout/{{project_id}}"), f"{V1}/bess/layout/proj-a",
         tripwires=["app.services.bess_layout_store.load_layout"],
         deny=(403,), owner=None),
    Case(("POST", f"{V1}/bess/layout/save"), f"{V1}/bess/layout/save",
         body={"project_id": "proj-a", "layout_geojson": {"type": "FeatureCollection", "features": []}},
         tripwires=["app.services.bess_layout_store.save_layout"],
         stubs={"app.services.bess_layout_store.load_layout": {}},
         deny=(403,), owner=None),
    Case(("POST", f"{V1}/bess/layout"), f"{V1}/bess/layout", body={"project_id": "proj-a"},
         tripwires=["app.services.bess_layout_store.save_layout"],
         deny=(403,), owner=None),
    Case(("POST", f"{V1}/bess/layout/manual"), f"{V1}/bess/layout/manual", body={"project_id": "proj-a"},
         tripwires=["app.services.bess_layout_store.save_layout"],
         deny=(403,), owner=None),

    # ── Stripe / billing ───────────────────────────────────────────────────
    Case(("POST", f"{V1}/stripe/subscription/change-plan"), f"{V1}/stripe/subscription/change-plan",
         body={"organizationId": "org-a", "targetPlan": "pro"}, services=STRIPE_SERVICES,
         deny=(403,), owner_setup=_role("uid-a", "orgAdmin"), owner_expect="reached"),
    # Plans replace the org's subscription: billing managers only (uid-a is in
    # org-a's orgAdmins). Reports and credits: any member (uid-a2 is a plain one).
    *[
        Case(("POST", f"{V1}/stripe/{name}"), f"{V1}/stripe/{name}", body=body, services=STRIPE_SERVICES,
             deny=(403,), owner="uid-a", owner_expect="reached")
        for name, body in [
            ("premium-checkout", {"organizationId": "org-a", "successUrl": "https://x/s", "cancelUrl": "https://x/c"}),
            ("pro-checkout", {"organizationId": "org-a", "successUrl": "https://x/s", "cancelUrl": "https://x/c"}),
        ]
    ],
    *[
        Case(("POST", f"{V1}/stripe/{name}"), f"{V1}/stripe/{name}", body=body, services=STRIPE_SERVICES,
             deny=(403,), owner="uid-a2", owner_expect="reached")
        for name, body in [
            ("report-payment", {"organizationId": "org-a", "reportId": "proj-a",
                                "successUrl": "https://x/s", "cancelUrl": "https://x/c"}),
            ("report-payment-embedded", {"organizationId": "org-a", "reportId": "proj-a", "returnUrl": "https://x/r"}),
            ("topup-payment", {"organizationId": "org-a", "creditCount": 5,
                               "successUrl": "https://x/s", "cancelUrl": "https://x/c"}),
            ("topup-payment-embedded", {"organizationId": "org-a", "creditCount": 5, "returnUrl": "https://x/r"}),
        ]
    ],
    Case(("POST", f"{V1}/stripe/cancel-session/{{session_id}}"), f"{V1}/stripe/cancel-session/cs_a",
         deny=(403, 404), owner="uid-a2", owner_expect="ok"),
    Case(("GET", f"{V1}/stripe/verify-session/{{session_id}}"), f"{V1}/stripe/verify-session/cs_a",
         services=["app.api.v1.endpoints.stripe.wallet_service", "app.api.v1.endpoints.stripe.subscription_service"],
         stubs={"stripe.checkout.Session.retrieve": _stripe_obj(
             id="cs_a", status="complete", payment_status="paid", expires_at=4102444800,
             metadata=_stripe_obj(organization_id="org-a", organizationId="org-a", payment_type="credit_topup",
                                  credit_count="5"))},
         deny=(403, 404), owner="uid-a2", owner_expect="reached"),
    Case(("POST", f"{V1}/stripe/invoice/{{invoice_id}}/sync-status"), f"{V1}/stripe/invoice/in_a/sync-status",
         stubs={"stripe.Invoice.retrieve": _stripe_obj(id="in_a", status="paid", hosted_invoice_url="https://x/i",
                                                       metadata={"organization_id": "org-a"})},
         deny=(403, 404), owner="uid-a2", owner_expect="ok"),

    # Report Builder is CIR-only. org-a is that organization for these cases, so
    # B (org-b) is refused at the org gate and A is the positive control.
    *[_report_builder(route, url, body) for route, url, body in _REPORT_BUILDER_CASES],
    Case(("GET", f"{V1}/report-builder/templates/{{template_id}}"),
         f"{V1}/report-builder/templates/builtin-blank",
         setup=_as_cir, owner_setup=_as_cir, owner_expect="ok"),
]
