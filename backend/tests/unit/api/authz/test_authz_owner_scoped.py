"""User B must not reach user A's resources.

For every OWNER_SCOPED route (see owner_cases.py): B's request is refused, no
tripwire past the ownership check runs, and none of A's documents are written.
Where a case defines an owner, the same request as A is the positive control —
it proves the refusal is an ownership decision, not missing test data.
"""
import asyncio
from contextlib import ExitStack
from unittest.mock import MagicMock, patch

import pytest

from authz.owner_cases import A_DOCS, CASES


class Tripwire(Exception):
    """Raised by anything the handler must not reach for a foreign caller."""


class _TripwireService:
    """Stands in for a service singleton: any method call trips."""

    def __init__(self, name, hits):
        self._name, self._hits = name, hits

    def __getattr__(self, attr):
        if attr.startswith("__"):
            raise AttributeError(attr)

        def tripped(*args, **kwargs):
            self._hits.append(f"{self._name}.{attr}")
            raise Tripwire(f"{self._name}.{attr}")
        return tripped


def _arm(stack, case):
    hits = []
    for target, value in case.stubs.items():
        stack.enter_context(patch(target, return_value=value))
    for target in case.tripwires:
        mock = MagicMock(side_effect=Tripwire(target))
        mock.side_effect = lambda *a, _t=target, **k: (hits.append(_t), (_ for _ in ()).throw(Tripwire(_t)))[1]
        stack.enter_context(patch(target, mock))
    for target in case.services:
        stack.enter_context(patch(target, _TripwireService(target.rsplit(".", 1)[-1], hits)))
    return hits


def _refused(case, resp):
    if case.sse and resp.status_code == 200:
        return "Access denied" in resp.text
    return resp.status_code in case.deny


def _params():
    for case in CASES:
        marks = [pytest.mark.xfail(strict=True, reason=case.known_gap)] if case.known_gap else []
        yield pytest.param(case, id=case.id, marks=marks)


@pytest.mark.parametrize("case", list(_params()))
async def test_other_user_is_refused(client, fs, as_user, case):
    if case.setup:
        case.setup(fs)
    as_user("uid-b")
    with ExitStack() as stack:
        hits = _arm(stack, case)
        resp = await asyncio.wait_for(client.request(case.route[0], case.url, json=case.body), timeout=30)
    detail = f"{case.id} as B -> {resp.status_code}: {resp.text[:300]}"
    assert _refused(case, resp), detail
    assert hits == [], f"{case.id}: handler went past the ownership check ({hits})"
    touched = [w for coll, doc in A_DOCS for w in fs.writes_to(coll, doc)]
    assert touched == [], f"{case.id}: wrote user A's documents {touched}"


@pytest.mark.parametrize("case", [c for c in CASES if c.owner and not c.known_gap], ids=lambda c: c.id)
async def test_owner_is_not_refused(client, fs, as_user, case):
    if case.owner_setup:
        case.owner_setup(fs)
    as_user(case.owner)
    with ExitStack() as stack:
        hits = _arm(stack, case)
        resp = await asyncio.wait_for(client.request(case.route[0], case.url, json=case.body), timeout=30)
    detail = f"{case.id} as owner -> {resp.status_code}: {resp.text[:300]}"
    assert resp.status_code not in (401, 403) and "Access denied" not in resp.text, detail
    if case.owner_expect == "ok":
        assert 200 <= resp.status_code < 300, detail
    elif case.owner_expect == "reached":
        assert hits, f"{case.id}: owner never got past the ownership check ({detail})"


@pytest.mark.parametrize("case", [c for c in CASES if c.route[1].endswith(("/premium-checkout", "/pro-checkout"))],
                         ids=lambda c: c.id)
async def test_plain_member_cannot_buy_a_plan_for_own_org(client, fs, as_user, case):
    """A plan purchase replaces the org's subscription, so membership alone is not enough."""
    as_user("uid-a2")
    with ExitStack() as stack:
        hits = _arm(stack, case)
        resp = await asyncio.wait_for(client.request(case.route[0], case.url, json=case.body), timeout=30)
    assert resp.status_code == 403, f"{case.id} as plain member -> {resp.status_code}: {resp.text[:300]}"
    assert hits == [], f"{case.id}: handler went past the billing check ({hits})"
