from fastapi import APIRouter, Response, HTTPException, Depends
from fastapi.responses import StreamingResponse
import firebase_admin
from firebase_admin import storage as fb_storage
from app.core.config import settings
from app.api.dependencies import get_current_user

router = APIRouter()

@router.get("/epsa-guide", response_class=Response, summary="Serve EPSA User Guide PDF")
async def get_epsa_user_guide(current_user=Depends(get_current_user)):
  """
  Streams the EPSA User Guide PDF from Firebase Storage as same-origin content.
  """
  path = "SOP/STANDARD_OPERATING_PROCEDURE_EPSA_COMPLETE_GUIDE.pdf"
  try:
    bucket = fb_storage.bucket(settings.FIREBASE_STORAGE_BUCKET, app=firebase_admin.get_app())
    blob = bucket.blob(path)
    if not blob.exists():
      raise HTTPException(status_code=404, detail="User guide not found")
    # Ensure metadata (size) is loaded
    blob.reload()
    total_size = int(blob.size or 0)

    def iter_chunks():
      chunk_size = 1024 * 1024  # 1 MB
      start = 0
      while start < total_size:
        end = min(start + chunk_size, total_size)
        data = blob.download_as_bytes(start=start, end=end - 1)
        if not data:
          break
        yield data
        start = end

    headers = {
      "Content-Disposition": "inline; filename=EPSA-User-Guide.pdf",
      "Cache-Control": "public, max-age=3600",
      "Content-Length": str(total_size),
      "Accept-Ranges": "bytes",
    }
    return StreamingResponse(iter_chunks(), media_type="application/pdf", headers=headers)
  except HTTPException:
    raise
  except Exception:
    raise HTTPException(status_code=500, detail="Failed to stream user guide")


