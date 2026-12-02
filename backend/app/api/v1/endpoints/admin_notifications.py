from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from pydantic import BaseModel, EmailStr
from typing import Dict, List, Optional
from app.api.dependencies import check_superadmin
from app.services.email_service import EmailService
from app.models.user import User
import asyncio

router = APIRouter()

# Token an admin can drop into the subject or body to greet each recipient by
# name. Double braces so it cannot collide with markup in the editor.
NAME_TOKEN = "{{name}}"
# Used when we hold no first name for an address, so nobody gets "Hi ,".
NAME_FALLBACK = "there"


class BroadcastRequest(BaseModel):
    subject: str
    html_content: str
    plain_content: Optional[str] = None
    recipients: List[EmailStr]
    # email -> first name. Optional: without it every recipient gets the fallback.
    recipient_names: Optional[Dict[str, str]] = None
    from_email: Optional[EmailStr] = None
    from_name: Optional[str] = None


def personalize(text: Optional[str], first_name: str) -> Optional[str]:
    """Swap the name token for this recipient's first name."""
    if not text:
        return text
    return text.replace(NAME_TOKEN, first_name)


def _first_name_for(req: BroadcastRequest, to_email: str) -> str:
    names = req.recipient_names or {}
    raw = names.get(to_email) or names.get(to_email.strip().lower()) or ""
    return raw.strip() or NAME_FALLBACK


async def _broadcast_task(req: BroadcastRequest):
    # limit concurrency to avoid flooding SMTP
    semaphore = asyncio.Semaphore(10)

    async def _send(to_email: str):
        async with semaphore:
            try:
                # Rendered per recipient, so the greeting differs even though the
                # draft is written once.
                first_name = _first_name_for(req, to_email)
                await EmailService.send_email_async(
                    to_email=to_email,
                    subject=personalize(req.subject, first_name),
                    html_content=personalize(req.html_content, first_name),
                    plain_content=personalize(req.plain_content, first_name),
                    from_email=req.from_email,
                    from_name=req.from_name,
                )
            except Exception:
                pass

    await asyncio.gather(*[_send(e) for e in req.recipients])


@router.post("/broadcast", summary="Send broadcast email to selected users")
async def send_broadcast(
    request: BroadcastRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(check_superadmin),
):
    if not request.recipients:
        raise HTTPException(status_code=400, detail="No recipients provided")

    # queue background task and return immediately
    background_tasks.add_task(_broadcast_task, request)
    return {"status": "queued", "requested": len(request.recipients), "queued": len(request.recipients)}


