from fastapi import APIRouter, HTTPException, File, UploadFile, Form, Request
from html import escape
from pydantic import BaseModel, ConfigDict, EmailStr, Field, ValidationError, field_validator
from typing import Optional, List, Union
from app.services.email_service import EmailService
from datetime import datetime
import logging
import base64
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.image import MIMEImage

logger = logging.getLogger(__name__)
router = APIRouter()

# This route needs no login and mails from support@epsa.app, so every field is
# bounded, validated and HTML-escaped before it reaches an email.
NAME_MAX_LEN = 100
COMPANY_MAX_LEN = 200
MESSAGE_MAX_LEN = 5000


class ContactFormRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    firstName: str = Field(min_length=1, max_length=NAME_MAX_LEN)
    lastName: str = Field(min_length=1, max_length=NAME_MAX_LEN)
    email: EmailStr
    company: Optional[str] = Field(None, max_length=COMPANY_MAX_LEN)
    message: str = Field(min_length=1, max_length=MESSAGE_MAX_LEN)

    @field_validator("firstName", "lastName", "company")
    @classmethod
    def single_line(cls, v: Optional[str]) -> Optional[str]:
        # Names go into the Subject header; line breaks have no business there.
        if v is not None and ("\r" in v or "\n" in v):
            raise ValueError("must be a single line")
        return v

class ContactFormResponse(BaseModel):
    success: bool
    message: str

@router.post("/submit", response_model=ContactFormResponse)
async def submit_contact_form(
    request: Request,
    firstName: Optional[str] = Form(None),
    lastName: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    company: Optional[str] = Form(None),
    message: Optional[str] = Form(None),
    images: Optional[Union[List[UploadFile], UploadFile]] = File(None)
):
    """
    Handle contact form submissions and send email notifications.
    Supports both JSON (without images) and multipart/form-data (with images).
    """
    try:
        # Handle both JSON and form-data requests
        if firstName is None:
            # JSON request (no form data)
            try:
                body = await request.json()
                firstName = body.get('firstName')
                lastName = body.get('lastName')
                email = body.get('email')
                company = body.get('company')
                message = body.get('message')
            except:
                raise HTTPException(status_code=400, detail="Invalid request format")
        
        if not firstName or not lastName or not email or not message:
            raise HTTPException(status_code=400, detail="Missing required fields: firstName, lastName, email, message")

        try:
            form = ContactFormRequest(
                firstName=firstName,
                lastName=lastName,
                email=email,
                company=company or None,
                message=message,
            )
        except ValidationError:
            raise HTTPException(status_code=400, detail="Invalid contact form fields")
        firstName, lastName, email = form.firstName, form.lastName, str(form.email)
        company, message = form.company, form.message
        # The plain-text body uses the raw values; the HTML body only these escaped copies.
        first_html, last_html = escape(firstName), escape(lastName)
        email_html, company_html, message_html = escape(email), escape(company or ""), escape(message)

        # Create email content
        subject = f"New Contact Form Submission - {firstName} {lastName}"
        
        # HTML content for the email
        html_content = f"""
        <html>
        <head>
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #2da9de; color: white; padding: 20px; text-align: center; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .field {{ margin-bottom: 15px; }}
                .label {{ font-weight: bold; color: #555; }}
                .value {{ color: #333; }}
                .message-box {{ background-color: white; padding: 15px; border-left: 4px solid #2da9de; margin-top: 20px; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>New Contact Form Submission</h1>
                    <p>EPSA - Energy Project Siting Assistant</p>
                </div>
                <div class="content">
                    <div class="field">
                        <div class="label">Name:</div>
                        <div class="value">{first_html} {last_html}</div>
                    </div>
                    <div class="field">
                        <div class="label">Email:</div>
                        <div class="value">{email_html}</div>
                    </div>
                    <div class="field">
                        <div class="label">Company:</div>
                        <div class="value">{company_html or 'Not provided'}</div>
                    </div>
                    <div class="field">
                        <div class="label">Submission Date:</div>
                        <div class="value">{datetime.now().strftime('%B %d, %Y at %I:%M %p')}</div>
                    </div>
                    <div class="message-box">
                        <div class="label">Message:</div>
                        <div class="value">{message_html}</div>
                    </div>
                </div>
            </div>
        </body>
        </html>
        """
        
        # Plain text content
        plain_content = f"""
New Contact Form Submission - EPSA

Name: {firstName} {lastName}
Email: {email}
Company: {company or 'Not provided'}
Submission Date: {datetime.now().strftime('%B %d, %Y at %I:%M %p')}

Message:
{message}

---
This message was sent from the EPSA contact form.
        """
        
        # Normalize images to always be a list
        image_list = []
        if images:
            if isinstance(images, list):
                image_list = images
            else:
                image_list = [images]
        
        # Process images if provided
        image_attachments = []
        if image_list:
            for image_file in image_list:
                if image_file.size > 5 * 1024 * 1024:  # 5MB limit
                    logger.warning(f"Image {image_file.filename} exceeds 5MB limit, skipping")
                    continue
                try:
                    image_data = await image_file.read()
                    image_attachments.append({
                        'filename': image_file.filename,
                        'content': image_data,
                        'content_type': image_file.content_type or 'image/jpeg'
                    })
                except Exception as e:
                    logger.error(f"Error reading image {image_file.filename}: {str(e)}")
        
        # Get admin emails from settings
        from app.core.config import settings
        admin_emails = settings.ADMIN_EMAIL.split(',') if settings.ADMIN_EMAIL else []
        
        # Send email to all admin emails
        email_sent = False
        for admin_email in admin_emails:
            admin_email = admin_email.strip()
            if admin_email:
                try:
                    # If there are images, we need to use a different approach
                    # For now, we'll embed images in HTML or attach them
                    if image_attachments:
                        # Update HTML to include image references
                        image_html = ""
                        for idx, img in enumerate(image_attachments):
                            img_base64 = base64.b64encode(img['content']).decode('utf-8')
                            img_name = escape(img['filename'] or '')
                            img_type = escape(img['content_type'])
                            image_html += f"""
                            <div class="field" style="margin-top: 20px;">
                                <div class="label">Attached Image {idx + 1}: {img_name}</div>
                                <div class="value">
                                    <img src="data:{img_type};base64,{img_base64}" 
                                         alt="{img_name}" 
                                         style="max-width: 100%; height: auto; border: 1px solid #ddd; border-radius: 4px; padding: 5px;" />
                                </div>
                            </div>
                            """
                        
                        html_content_with_images = html_content.replace('</div>', image_html + '</div>', 1)
                        
                        await EmailService.send_email_async(
                            to_email=admin_email,
                            subject=subject,
                            html_content=html_content_with_images,
                            plain_content=plain_content + f"\n\n{len(image_attachments)} image(s) attached.",
                            from_email="support@epsa.app",
                            from_name="EPSA Support"
                        )
                    else:
                        await EmailService.send_email_async(
                            to_email=admin_email,
                            subject=subject,
                            html_content=html_content,
                            plain_content=plain_content,
                            from_email="support@epsa.app",
                            from_name="EPSA Support"
                        )
                    email_sent = True
                    logger.info(f"Contact form notification sent to {admin_email}")
                except Exception as e:
                    logger.error(f"Failed to send contact form notification to {admin_email}: {str(e)}")
        
        if not email_sent:
            logger.warning("No admin emails configured or all email sends failed")
        
        # Send confirmation email to the user. Anyone can put any address in this
        # form, so the confirmation is a fixed text with nothing from the submission
        # in it (not even the name): it cannot carry an attacker's words or links.
        try:
            user_subject = "Thank you for contacting EPSA"
            user_html_content = f"""
            <html>
            <head>
                <style>
                    body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                    .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                    .header {{ background-color: #2da9de; color: white; padding: 20px; text-align: center; }}
                    .content {{ padding: 20px; background-color: #f9f9f9; }}
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>Thank you for contacting EPSA</h1>
                    </div>
                    <div class="content">
                        <p>Hello,</p>
                        <p>Thank you for reaching out to us. We have received your message and will get back to you within 24-48 hours.</p>
                        <p>In the meantime, you can:</p>
                        <ul>
                            <li><a href="https://calendly.com/svelan-cleantechir/30min">Book a demo</a> to see EPSA in action</p>
                            <li>Visit our <a href="https://epsa.app/map">platform</a> to explore our features</li>
                        </ul>
                        <p>Best regards,<br>The EPSA Team</p>
                    </div>
                </div>
            </body>
            </html>
            """
            
            await EmailService.send_email_async(
                to_email=email,
                subject=user_subject,
                html_content=user_html_content,
                from_email="support@epsa.app",
                from_name="EPSA Support"
            )
            logger.info(f"Confirmation email sent to {email}")
        except Exception as e:
            logger.error(f"Failed to send confirmation email to {email}: {str(e)}")
        
        return ContactFormResponse(
            success=True,
            message="Thank you for your message. We'll get back to you within 24-48 hours."
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error processing contact form submission: {str(e)}")
        raise HTTPException(
            status_code=500, 
            detail="An error occurred while processing your request. Please try again later."
        ) 