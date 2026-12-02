import re
from dataclasses import dataclass
from typing import Optional, Tuple
from difflib import SequenceMatcher


GENERIC_EMAIL_DOMAINS = {
    "gmail.com",
    "yahoo.com",
    "outlook.com",
    "hotmail.com",
    "icloud.com",
    "aol.com",
    "proton.me",
    "protonmail.com",
    "live.com",
    "msn.com",
}

_TEST_ORG_SUFFIX_TOKENS = frozenset({
    "test",
    "testing",
    "sandbox",
    "staging",
    "demo",
})

_TEST_ORG_SUFFIX_RE = re.compile(
    r"[-_\s](test|testing|sandbox|staging|demo)\s*$",
    re.IGNORECASE,
)

_NAME_STOPWORDS = {
    "the",
    "of",
    "and",
    "inc",
    "incorporated",
    "llc",
    "ltd",
    "limited",
    "corp",
    "corporation",
    "co",
    "company",
    "plc",
    "sa",
    "ag",
    "gmbh",
}


@dataclass(frozen=True)
class OrgMatch:
    organization_id: str
    organization_name: str
    reason: str  # e.g. allowed_domain|contact_email_domain|name_similarity
    is_generic_email_domain: bool = False


def _email_domain(email: str) -> str:
    email = (email or "").strip().lower()
    if "@" not in email:
        return ""
    return email.split("@", 1)[1].strip().lower()


def _org_contact_email(org_data: dict) -> str:
    """Support legacy snake_case and camelCase contact email fields."""
    return str(
        org_data.get("contactEmail")
        or org_data.get("contact_email")
        or ""
    ).strip()


def is_org_match_candidate(org_data: dict) -> bool:
    """
    Only active organizations participate in name/email matching and join blocking.
    Inactive, archived, or deactivated orgs are ignored (e.g. legacy *_am accounts).
    """
    status = str(org_data.get("status") or "").lower().strip()
    is_active_flag = org_data.get("isActive")

    if status in {"inactive", "deleted", "archived", "suspended", "cancelled"}:
        return False
    if is_active_flag is False:
        return False

    if status == "active":
        return True
    if is_active_flag is True:
        return True

    return False


def is_test_org_name(name: str) -> bool:
    """
    True for orgs clearly meant for testing, e.g. 'CIR-Test', 'Acme Corp Test'.
    These are deprioritized when a production org also matches.
    """
    raw = (name or "").strip()
    if not raw:
        return False
    if _TEST_ORG_SUFFIX_RE.search(raw):
        return True
    tokens = normalize_org_name(raw).split()
    return bool(tokens) and tokens[-1] in _TEST_ORG_SUFFIX_TOKENS


def normalize_org_name(name: str) -> str:
    """
    Normalize an organization name for dedup / matching.
    - lower
    - remove punctuation
    - collapse whitespace
    """
    s = (name or "").strip().lower()
    # replace punctuation with space
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _name_tokens(name: str) -> list[str]:
    base = normalize_org_name(name)
    if not base:
        return []
    toks = [t for t in base.split(" ") if t and t not in _NAME_STOPWORDS]
    return toks


def _acronym(tokens: list[str]) -> str:
    return "".join(t[0] for t in tokens if t)


def _token_set_similarity(a_tokens: list[str], b_tokens: list[str]) -> float:
    """
    Rough 'token set ratio' without extra deps:
    compare overlap and residuals with SequenceMatcher.
    """
    if not a_tokens or not b_tokens:
        return 0.0
    a_set = set(a_tokens)
    b_set = set(b_tokens)
    inter = sorted(a_set & b_set)
    if not inter:
        return 0.0
    a_rem = sorted(a_set - b_set)
    b_rem = sorted(b_set - a_set)
    s1 = " ".join(inter)
    s2 = " ".join(inter + a_rem)
    s3 = " ".join(inter + b_rem)
    r1 = SequenceMatcher(None, s1, s2).ratio()
    r2 = SequenceMatcher(None, s1, s3).ratio()
    r3 = SequenceMatcher(None, s2, s3).ratio()
    return max(r1, r2, r3)


def _name_similarity(a: str, b: str) -> float:
    """
    Heavier similarity than simple normalization:
    - token overlap / token-set similarity (handles abbreviations, word order)
    - SequenceMatcher on normalized string (handles typos)
    - acronym match boost (e.g. 'Department of Transportation' vs 'DOT')
    """
    a_norm = normalize_org_name(a)
    b_norm = normalize_org_name(b)
    if not a_norm or not b_norm:
        return 0.0

    a_tokens = _name_tokens(a_norm)
    b_tokens = _name_tokens(b_norm)

    seq = SequenceMatcher(None, a_norm, b_norm).ratio()
    tok = _token_set_similarity(a_tokens, b_tokens)

    a_acr = _acronym(a_tokens)
    b_acr = _acronym(b_tokens)
    acr = 1.0 if (a_acr and b_acr and (a_acr == b_acr)) else 0.0

    # Acronym input detection (e.g. "CIR" typed by user). Treat it as acronym for matching.
    # We compare the user's raw normalized input (letters only) against the computed acronym.
    a_compact = re.sub(r"[^a-z]", "", a_norm)
    b_compact = re.sub(r"[^a-z]", "", b_norm)
    if 2 <= len(a_compact) <= 8 and a_compact.isalpha():
        if a_compact == b_acr and b_acr:
            acr = max(acr, 1.0)
    if 2 <= len(b_compact) <= 8 and b_compact.isalpha():
        if b_compact == a_acr and a_acr:
            acr = max(acr, 1.0)

    # weighted blend; tuned to reduce false positives
    return max(seq * 0.65 + tok * 0.35, tok, seq, acr * 0.90)


def _partition_test_orgs(
    organizations: list[Tuple[str, dict]],
) -> tuple[list[Tuple[str, dict]], list[Tuple[str, dict]]]:
    production: list[Tuple[str, dict]] = []
    test_orgs: list[Tuple[str, dict]] = []
    for org_id, org in organizations:
        if not is_org_match_candidate(org):
            continue
        name = org.get("name") or ""
        if is_test_org_name(name):
            test_orgs.append((org_id, org))
        else:
            production.append((org_id, org))
    return production, test_orgs


def _org_by_id(
    organizations: list[Tuple[str, dict]],
    org_id: str,
) -> Optional[dict]:
    for oid, org in organizations:
        if oid == org_id:
            return org
    return None


def _match_unique_domain(
    organizations: list[Tuple[str, dict]],
    domain: str,
    *,
    reason: str,
    domain_predicate,
) -> Optional[OrgMatch]:
    """Return a match only when exactly one org in a pool satisfies the domain predicate."""
    if not domain:
        return None
    production, test_orgs = _partition_test_orgs(organizations)
    for pool in (production, test_orgs):
        matches: list[Tuple[str, dict]] = []
        for org_id, org in pool:
            if not is_org_match_candidate(org):
                continue
            if domain_predicate(org, domain):
                matches.append((org_id, org))
        if len(matches) == 1:
            org_id, org = matches[0]
            return OrgMatch(
                organization_id=org_id,
                organization_name=org.get("name") or "",
                reason=reason,
                is_generic_email_domain=False,
            )
    return None


def _pick_from_pool(
    pool: list[tuple[float, OrgMatch]],
    *,
    min_score: float,
    min_gap: float,
) -> Optional[OrgMatch]:
    qualifying = [(s, m) for s, m in pool if s >= min_score]
    if not qualifying:
        return None
    qualifying.sort(key=lambda x: x[0], reverse=True)
    best_score, best = qualifying[0]
    second_score = qualifying[1][0] if len(qualifying) > 1 else 0.0
    if len(qualifying) == 1:
        return best
    if (best_score - second_score) >= min_gap:
        return best
    return None


def _pick_best_name_match(scored: list[tuple[float, OrgMatch]]) -> Optional[OrgMatch]:
    if not scored:
        return None

    production = [(s, m) for s, m in scored if not is_test_org_name(m.organization_name)]
    test_orgs = [(s, m) for s, m in scored if is_test_org_name(m.organization_name)]

    # Prefer production orgs; allow slightly lower threshold for acronym-style matches (e.g. CIR -> Cleantech Industry Resources).
    if production:
        picked = _pick_from_pool(production, min_score=0.85, min_gap=0.05)
        if picked:
            return picked

    # Only fall back to test/sandbox orgs when no production org qualifies.
    if test_orgs:
        return _pick_from_pool(test_orgs, min_score=0.92, min_gap=0.05)

    return None


def _enforcement_tiebreak_key(
    item: tuple[float, OrgMatch],
    organizations: list[Tuple[str, dict]],
) -> tuple[float, int, int, str]:
    """Prefer subscribed / larger orgs when multiple names collide."""
    score, match = item
    org_data = _org_by_id(organizations, match.organization_id) or {}
    has_sub = 1 if org_data.get("subscriptionId") else 0
    member_count = int(org_data.get("memberCount") or 0)
    return (score, has_sub, member_count, match.organization_id)


def _pick_top_name_match_for_enforcement(
    scored: list[tuple[float, OrgMatch]],
    organizations: list[Tuple[str, dict]],
    *,
    min_score: float = 0.85,
) -> Optional[OrgMatch]:
    """
    When several orgs share the same name, still pick one for blocking flows
    (generic email / duplicate org prevention). Assignment flows keep using
    _pick_best_name_match so ambiguous joins stay rejected.
    """
    if not scored:
        return None

    production = [
        (s, m) for s, m in scored
        if not is_test_org_name(m.organization_name) and s >= min_score
    ]
    if production:
        production.sort(
            key=lambda item: _enforcement_tiebreak_key(item, organizations),
            reverse=True,
        )
        return production[0][1]

    test_orgs = [
        (s, m) for s, m in scored
        if is_test_org_name(m.organization_name) and s >= 0.92
    ]
    if not test_orgs:
        return None
    test_orgs.sort(
        key=lambda item: _enforcement_tiebreak_key(item, organizations),
        reverse=True,
    )
    return test_orgs[0][1]


def _score_name_matches(
    user_org_name: str,
    organizations: list[Tuple[str, dict]],
) -> list[tuple[float, OrgMatch]]:
    target = (user_org_name or "").strip()
    if not target:
        return []
    scored: list[tuple[float, OrgMatch]] = []
    for org_id, org in organizations:
        if not is_org_match_candidate(org):
            continue
        org_name = org.get("name") or ""
        if not org_name:
            continue
        score = _name_similarity(target, org_name)
        if score > 0:
            scored.append(
                (
                    score,
                    OrgMatch(
                        organization_id=org_id,
                        organization_name=org_name,
                        reason="name_similarity",
                        is_generic_email_domain=False,
                    ),
                )
            )
    return scored


class OrgMatchingService:
    """
    Stateless helper. Firestore I/O is performed by caller and passed in.
    """

    @staticmethod
    def list_active_organizations(db) -> list[Tuple[str, dict]]:
        out: list[Tuple[str, dict]] = []
        for doc in db.collection("organizations").stream():
            data = doc.to_dict() or {}
            if is_org_match_candidate(data):
                out.append((doc.id, data))
        return out

    @staticmethod
    def match_existing_org_by_name(
        user_org_name: str,
        organizations: list[Tuple[str, dict]],
    ) -> Optional[OrgMatch]:
        return _pick_best_name_match(_score_name_matches(user_org_name, organizations))

    @staticmethod
    def match_existing_org_by_name_for_enforcement(
        user_org_name: str,
        organizations: list[Tuple[str, dict]],
    ) -> Optional[OrgMatch]:
        scored = _score_name_matches(user_org_name, organizations)
        return _pick_top_name_match_for_enforcement(scored, organizations)

    @staticmethod
    def org_corporate_domains(
        org_id: str,
        org_data: dict,
        member_domain_org_map: Optional[dict[str, str]] = None,
    ) -> set[str]:
        domains: set[str] = set()
        contact_domain = _email_domain(_org_contact_email(org_data))
        if contact_domain and contact_domain not in GENERIC_EMAIL_DOMAINS:
            domains.add(contact_domain)
        for raw in org_data.get("allowedDomains") or []:
            domain = str(raw).strip().lower()
            if domain and domain not in GENERIC_EMAIL_DOMAINS:
                domains.add(domain)
        if member_domain_org_map:
            for domain, mapped_org_id in member_domain_org_map.items():
                if mapped_org_id == org_id and domain not in GENERIC_EMAIL_DOMAINS:
                    domains.add(domain)
        return domains

    @staticmethod
    def user_email_matches_org(
        user_email: str,
        org_id: str,
        org_data: dict,
        member_domain_org_map: Optional[dict[str, str]] = None,
    ) -> bool:
        domain = _email_domain(user_email)
        if not domain or domain in GENERIC_EMAIL_DOMAINS:
            return False
        return domain in OrgMatchingService.org_corporate_domains(
            org_id, org_data, member_domain_org_map
        )

    @staticmethod
    def get_org_email_requirement_violation(
        *,
        user_email: str,
        user_org_name: str,
        organizations: list[Tuple[str, dict]],
        member_domain_org_map: Optional[dict[str, str]] = None,
    ) -> Optional[str]:
        """
        When the provided org name matches an existing org, the user must register with
        that org's email domain (from contactEmail / allowedDomains / member emails).
        Returns an error message when registration should be blocked.
        """
        name_match = OrgMatchingService.match_existing_org_by_name_for_enforcement(
            user_org_name=user_org_name,
            organizations=organizations,
        )
        if not name_match:
            return None

        org_id = name_match.organization_id
        org_data = _org_by_id(organizations, org_id) or {}
        org_name = name_match.organization_name
        user_domain = _email_domain(user_email)

        if OrgMatchingService.user_email_matches_org(
            user_email, org_id, org_data, member_domain_org_map
        ):
            return None

        if user_domain in GENERIC_EMAIL_DOMAINS:
            contact_domain = _email_domain(_org_contact_email(org_data))
            if contact_domain and contact_domain not in GENERIC_EMAIL_DOMAINS:
                return (
                    f"Organization '{org_name}' already exists. "
                    f"Please register with your organization email (e.g. *@{contact_domain}, not {user_domain})."
                )
            return (
                f"Organization '{org_name}' already exists. "
                f"Please register with your organization email (not {user_domain})."
            )

        contact_domain = _email_domain(_org_contact_email(org_data))
        if contact_domain and contact_domain not in GENERIC_EMAIL_DOMAINS:
            return (
                f"Organization '{org_name}' already exists. "
                f"Please register with your organization email (e.g. *@{contact_domain})."
            )
        return (
            f"Organization '{org_name}' already exists. "
            f"Please register with your organization email address."
        )

    @staticmethod
    def build_member_domain_org_map(user_records: list[dict]) -> dict[str, str]:
        """
        Map corporate email domain -> organization id when exactly one org has members on that domain.
        Strong signal: member email domains are typically unique per organization.
        """
        domain_orgs: dict[str, set[str]] = {}
        for user in user_records:
            org_id = user.get("organizationId")
            email = user.get("email") or ""
            if not org_id:
                continue
            domain = _email_domain(str(email))
            if not domain or domain in GENERIC_EMAIL_DOMAINS:
                continue
            domain_orgs.setdefault(domain, set()).add(str(org_id))
        return {domain: next(iter(org_ids)) for domain, org_ids in domain_orgs.items() if len(org_ids) == 1}

    @staticmethod
    def fetch_member_domain_org_map(db) -> dict[str, str]:
        users: list[dict] = []
        for doc in db.collection("users").stream():
            data = doc.to_dict() or {}
            if data.get("organizationId"):
                users.append(data)
        return OrgMatchingService.build_member_domain_org_map(users)

    @staticmethod
    def match_existing_org(
        *,
        user_email: str,
        user_org_name: str,
        organizations: list[Tuple[str, dict]],
        member_domain_org_map: Optional[dict[str, str]] = None,
    ) -> Optional[OrgMatch]:
        """
        organizations: list of (org_id, org_data_dict)

        Matching order (non-generic email):
        0) existing member email domain maps uniquely to one org
        1) allowedDomains contains user's email domain (unique match)
        2) org.contactEmail domain matches user's email domain (unique match)
        3) name similarity (unambiguous)
        """
        domain = _email_domain(user_email)
        if not domain:
            return None

        is_generic = domain in GENERIC_EMAIL_DOMAINS

        # 0) member email domain — strongest signal when unambiguous
        if not is_generic and member_domain_org_map and domain in member_domain_org_map:
            org_id = member_domain_org_map[domain]
            org = _org_by_id(organizations, org_id)
            if org is not None:
                return OrgMatch(
                    organization_id=org_id,
                    organization_name=org.get("name") or "",
                    reason="member_email_domain",
                    is_generic_email_domain=False,
                )

        # 1) allowedDomains match (unique per pool; production first)
        if not is_generic:
            def _allowed_predicate(org: dict, d: str) -> bool:
                allowed = org.get("allowedDomains") or []
                allowed = [str(x).strip().lower() for x in allowed if str(x).strip()]
                return d in allowed

            match = _match_unique_domain(
                organizations,
                domain,
                reason="allowed_domain",
                domain_predicate=_allowed_predicate,
            )
            if match:
                return match

        # 2) contactEmail domain match (unique per pool; production first)
        if not is_generic:
            def _contact_predicate(org: dict, d: str) -> bool:
                contact_email = _org_contact_email(org).lower()
                return bool(contact_email) and _email_domain(contact_email) == d

            match = _match_unique_domain(
                organizations,
                domain,
                reason="contact_email_domain",
                domain_predicate=_contact_predicate,
            )
            if match:
                return match

        # 3) name similarity match (must be unambiguous)
        # Note: for generic domains, we *only* do this to detect “org exists” and block with guidance.
        target = (user_org_name or "").strip()
        if not target:
            return None

        scored_with_generic: list[tuple[float, OrgMatch]] = []
        for score, match in _score_name_matches(target, organizations):
            scored_with_generic.append(
                (
                    score,
                    OrgMatch(
                        organization_id=match.organization_id,
                        organization_name=match.organization_name,
                        reason=match.reason,
                        is_generic_email_domain=is_generic,
                    ),
                )
            )

        picked = _pick_best_name_match(scored_with_generic)
        if picked:
            return picked

        # Generic email: still block duplicate org creation when the name clearly
        # matches an existing org, even if multiple org docs share that name.
        if is_generic:
            enforcement = _pick_top_name_match_for_enforcement(
                scored_with_generic,
                organizations,
            )
            if enforcement:
                return OrgMatch(
                    organization_id=enforcement.organization_id,
                    organization_name=enforcement.organization_name,
                    reason=enforcement.reason,
                    is_generic_email_domain=True,
                )

        return None

    @staticmethod
    def resolve_pending_org_join(
        db,
        *,
        user_email: str,
        user_org_name: str,
    ) -> Optional[tuple[str, str, dict]]:
        """
        When an existing org (with admins) matches the user's org name and the user
        has a valid org email, they should await org admin approval — not upgrade.
        """
        from app.services.org_admin_service import org_has_admin

        if not (user_org_name or "").strip():
            return None

        org_candidates = OrgMatchingService.list_active_organizations(db)
        member_domain_map = OrgMatchingService.fetch_member_domain_org_map(db)

        if OrgMatchingService.get_org_email_requirement_violation(
            user_email=user_email,
            user_org_name=user_org_name,
            organizations=org_candidates,
            member_domain_org_map=member_domain_map,
        ):
            return None

        match = OrgMatchingService.match_existing_org(
            user_email=user_email,
            user_org_name=user_org_name,
            organizations=org_candidates,
            member_domain_org_map=member_domain_map,
        )
        if not match or match.is_generic_email_domain:
            return None

        org_id = match.organization_id
        org_data = _org_by_id(org_candidates, org_id) or {}
        if not org_data:
            org_doc = db.collection("organizations").document(org_id).get()
            org_data = org_doc.to_dict() if org_doc.exists else {}

        if not org_has_admin(db, org_id, org_data):
            return None

        domain_match_reasons = {
            "member_email_domain",
            "allowed_domain",
            "contact_email_domain",
        }
        if match.reason not in domain_match_reasons and not OrgMatchingService.user_email_matches_org(
            user_email,
            org_id,
            org_data,
            member_domain_map,
        ):
            return None

        return (org_id, match.organization_name, org_data)

