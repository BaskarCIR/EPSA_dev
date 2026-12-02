from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.auth import get_current_user
from app.models.user import User
from app.services.datacenter_map_images import (
    DATACENTER_IMAGE_PREFIX,
    POPUP_SIGNED_IMAGE_TTL_SECONDS,
    normalize_datacenter_storage_path,
    sign_datacenter_map_image,
)

router = APIRouter()


@router.get("/signed-image-url")
async def get_datacenter_signed_image_url(
    path: str = Query(
        ...,
        description="Firebase Storage object path (e.g. datacenter_map_images/foo.png)",
    ),
    current_user: User = Depends(get_current_user),
):
    """
    Short-lived signed URL for explore-map datacenter popups (authenticated users only).
    """
    _ = current_user

    normalized = normalize_datacenter_storage_path(path)
    if not normalized:
        raise HTTPException(status_code=400, detail="path is required")

    if not normalized.startswith(DATACENTER_IMAGE_PREFIX):
        raise HTTPException(
            status_code=400,
            detail=f"path must start with {DATACENTER_IMAGE_PREFIX}",
        )

    signed = sign_datacenter_map_image(
        normalized, expiration_seconds=POPUP_SIGNED_IMAGE_TTL_SECONDS
    )
    if not signed:
        raise HTTPException(status_code=404, detail="Image not found")

    return {
        "signed_url": signed,
        "expires_seconds": POPUP_SIGNED_IMAGE_TTL_SECONDS,
    }
