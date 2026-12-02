"""Authenticated GeoServer proxy — requires Firebase JWT (same as other API routes).

On top of authentication, paid layers are gated by the Basic-plan layer packs.
In production nginx serves /geoserver/ directly and authorises each request with an
auth_request subrequest to /verify, so /verify must see the original query string:
nginx passes it as X-Original-URI. Without that header there are no layer names to
check and the request is allowed, which is what happens on older nginx configs.
"""

from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status

from app.core import layer_packs as lp
from app.core.auth import get_current_user
from app.models.user import User
from app.services.geoserver_service import geoserver_service
from app.services.layer_pack_service import layer_pack_service

router = APIRouter()


def _refuse_unchecked_params(refused: List[str]) -> None:
    """403 for OGC parameters that could read a layer without naming it.

    403 rather than 400 because nginx auth_request only understands 2xx/401/403.
    """
    if refused:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error": "unsupported_parameter",
                "message": "These GeoServer request parameters are not allowed.",
                "parameters": refused,
            },
        )


def _enforce_layer_packs(user: User, layer_names: List[str]) -> None:
    """403 when the caller asked for a layer their organization has not bought."""
    if not layer_names:
        return

    denied = layer_pack_service.denied_packs_for_geoserver_layers(
        organization_id=getattr(user, "organizationId", None),
        layer_names=layer_names,
    )
    if not denied:
        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={
            "error": "layer_pack_required",
            "message": "This layer is part of a paid layer pack.",
            "requiredPacks": denied,
            "packNames": [lp.PACK_NAMES[pack] for pack in denied],
        },
    )


@router.get("/verify")
async def verify_geoserver_access(
    current_user: User = Depends(get_current_user),
    x_original_uri: Optional[str] = Header(default=None, alias="X-Original-URI"),
) -> Response:
    """Used by nginx auth_request to gate /geoserver/ on epsa.app."""
    _refuse_unchecked_params(lp.refused_params_from_uri(x_original_uri))
    _enforce_layer_packs(current_user, lp.layer_names_from_uri(x_original_uri))
    return Response(status_code=200)


@router.get("/epsa/wfs")
async def proxy_wfs(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> Response:
    params = dict(request.query_params)
    _refuse_unchecked_params(lp.refused_params_from_params(params))
    _enforce_layer_packs(current_user, lp.layer_names_from_params(params))
    return await geoserver_service.proxy_get("epsa", "wfs", params)


@router.get("/epsa/wms")
async def proxy_wms(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> Response:
    params = dict(request.query_params)
    _refuse_unchecked_params(lp.refused_params_from_params(params))
    _enforce_layer_packs(current_user, lp.layer_names_from_params(params))
    return await geoserver_service.proxy_get("epsa", "wms", params)


@router.get("/epsa/ows")
async def proxy_ows(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> Response:
    params = dict(request.query_params)
    _refuse_unchecked_params(lp.refused_params_from_params(params))
    _enforce_layer_packs(current_user, lp.layer_names_from_params(params))
    return await geoserver_service.proxy_get("epsa", "ows", params)
