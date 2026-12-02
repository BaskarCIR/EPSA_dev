import base64
import html
import logging
import re
import smtplib
import ssl
import asyncio
from datetime import datetime
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import List, Optional, Tuple
from app.core.config import settings

_DATA_URI_IMG_RE = re.compile(
    r'(<img\b[^>]*?\bsrc=["\'])data:(image/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)(["\'])',
    re.IGNORECASE,
)

logger = logging.getLogger(__name__)

class EmailService:
    @staticmethod
    def _get_smtp_config():
        """Get SMTP configuration from environment variables"""
        return {
            "smtp_server": getattr(settings, 'SMTP_SERVER', 'smtp.hostinger.com'),
            "smtp_port": getattr(settings, 'SMTP_PORT', 465),
            "smtp_username": getattr(settings, 'EMAIL_USER', ''),
            "smtp_password": getattr(settings, 'EMAIL_PASS', ''),
            # Prefer explicit FROM_EMAIL if provided; otherwise use SMTP auth user
            "from_email": getattr(settings, 'FROM_EMAIL', '') or getattr(settings, 'EMAIL_USER', ''),
            "from_name": getattr(settings, 'FROM_NAME', 'EPSA - Energy Project Siting Assistant')
        }

    @staticmethod
    def inline_data_uri_images(html_content: str) -> Tuple[str, List[Tuple[str, str, bytes]]]:
        """Replace data-URI <img> tags with cid: references for email clients."""
        parts: List[Tuple[str, str, bytes]] = []

        def _replace(match: re.Match) -> str:
            mime = match.group(2).lower()
            try:
                raw = base64.b64decode(re.sub(r"\s+", "", match.group(3)))
            except Exception:
                return match.group(0)
            if not raw:
                return match.group(0)
            cid = f"epsa-img-{len(parts)}"
            parts.append((cid, mime, raw))
            return f"{match.group(1)}cid:{cid}{match.group(4)}"

        return _DATA_URI_IMG_RE.sub(_replace, html_content or ""), parts

    @staticmethod
    def _compose_message(
        *,
        to_email: str,
        subject: str,
        html_content: str,
        plain_content: Optional[str],
        effective_from_email: str,
        effective_from_name: str,
        smtp_username: str,
    ) -> MIMEMultipart:
        html, images = EmailService.inline_data_uri_images(html_content)
        if images:
            message: MIMEMultipart = MIMEMultipart("related")
            alternative = MIMEMultipart("alternative")
            message.attach(alternative)
            if plain_content:
                alternative.attach(MIMEText(plain_content, "plain"))
            alternative.attach(MIMEText(html, "html"))
            for cid, mime, raw in images:
                subtype = mime.split("/", 1)[-1] or "png"
                img = MIMEImage(raw, _subtype=subtype)
                img.add_header("Content-ID", f"<{cid}>")
                img.add_header("Content-Disposition", "inline", filename=f"{cid}.{subtype}")
                message.attach(img)
        else:
            message = MIMEMultipart("alternative")
            if plain_content:
                message.attach(MIMEText(plain_content, "plain"))
            message.attach(MIMEText(html, "html"))

        message["Subject"] = subject
        message["From"] = f"{effective_from_name} <{effective_from_email}>"
        message["Sender"] = smtp_username
        message["Reply-To"] = effective_from_email
        message["List-Unsubscribe"] = f"<mailto:{effective_from_email}?subject=unsubscribe>"
        message["To"] = to_email
        return message

    @staticmethod
    async def send_email_async(
        to_email: str,
        subject: str,
        html_content: str,
        plain_content: Optional[str] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
    ):
        """Send email using SMTP asynchronously"""
        def _send_email_sync():
            try:
                smtp_config = EmailService._get_smtp_config()
                
                # Validate configuration
                if not smtp_config["smtp_username"] or not smtp_config["smtp_password"]:
                    logger.warning("SMTP credentials not configured. Email not sent.")
                    return False

                effective_from_email = (from_email or smtp_config['from_email'])
                effective_from_name = (from_name or smtp_config['from_name'])
                message = EmailService._compose_message(
                    to_email=to_email,
                    subject=subject,
                    html_content=html_content,
                    plain_content=plain_content,
                    effective_from_email=effective_from_email,
                    effective_from_name=effective_from_name,
                    smtp_username=smtp_config["smtp_username"],
                )

                # Create secure connection and send email (Hostinger/standard SMTP)
                context = ssl.create_default_context()
                # Broadly compatible ciphers
                context.set_ciphers('HIGH:!DH:!aNULL')
                
                if int(smtp_config["smtp_port"]) == 465:
                    # SMTPS (implicit TLS)
                    with smtplib.SMTP_SSL(smtp_config["smtp_server"], smtp_config["smtp_port"], context=context) as server:
                        server.login(smtp_config["smtp_username"], smtp_config["smtp_password"])
                        server.sendmail(effective_from_email, to_email, message.as_string())
                else:
                    # STARTTLS
                    with smtplib.SMTP(smtp_config["smtp_server"], smtp_config["smtp_port"]) as server:
                        server.starttls(context=context)
                        server.login(smtp_config["smtp_username"], smtp_config["smtp_password"])
                        server.sendmail(effective_from_email, to_email, message.as_string())

                logger.info(f"Email sent successfully to {to_email}")
                return True

            except Exception as e:
                logger.error(f"Failed to send email to {to_email}: {str(e)}")
                return False

        # Run the blocking SMTP operation in a thread pool
        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(None, _send_email_sync)

    @staticmethod
    def send_email(
        to_email: str,
        subject: str,
        html_content: str,
        plain_content: Optional[str] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
    ):
        """Send email using SMTP (synchronous version for backward compatibility)"""
        try:
            smtp_config = EmailService._get_smtp_config()
            
            # Validate configuration
            if not smtp_config["smtp_username"] or not smtp_config["smtp_password"]:
                logger.warning("SMTP credentials not configured. Email not sent.")
                return False

            effective_from_email = (from_email or smtp_config['from_email'])
            effective_from_name = (from_name or smtp_config['from_name'])
            message = EmailService._compose_message(
                to_email=to_email,
                subject=subject,
                html_content=html_content,
                plain_content=plain_content,
                effective_from_email=effective_from_email,
                effective_from_name=effective_from_name,
                smtp_username=smtp_config["smtp_username"],
            )

            # Create secure connection and send email (Hostinger/standard SMTP)
            context = ssl.create_default_context()
            context.set_ciphers('HIGH:!DH:!aNULL')
            if int(smtp_config["smtp_port"]) == 465:
                with smtplib.SMTP_SSL(smtp_config["smtp_server"], smtp_config["smtp_port"], context=context) as server:
                    server.login(smtp_config["smtp_username"], smtp_config["smtp_password"])
                    server.sendmail(effective_from_email, to_email, message.as_string())
            else:
                with smtplib.SMTP(smtp_config["smtp_server"], smtp_config["smtp_port"]) as server:
                    server.starttls(context=context)
                    server.login(smtp_config["smtp_username"], smtp_config["smtp_password"])
                    server.sendmail(effective_from_email, to_email, message.as_string())

            logger.info(f"Email sent successfully to {to_email}")
            return True

        except Exception as e:
            logger.error(f"Failed to send email to {to_email}: {str(e)}")
            return False

    @staticmethod
    async def send_registration_notification_async(
        user_email: str,
        user_name: str,
        admin_emails: Optional[str] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
    ):
        """Send registration notification emails asynchronously"""
        try:
            # Create tasks for concurrent email sending
            tasks = []
            
            # Add welcome email task
            tasks.append(EmailService._send_welcome_email_async(user_email, user_name, from_email=from_email, from_name=from_name))
            
            # Add admin notification tasks
            if admin_emails:
                # Handle multiple admin emails (comma-separated)
                email_list = [email.strip() for email in admin_emails.split(',') if email.strip()]
                for admin_email in email_list:
                    tasks.append(EmailService._send_admin_notification_async(admin_email, user_email, user_name, from_email=from_email, from_name=from_name))
            
            # Send all emails concurrently
            results = await asyncio.gather(*tasks, return_exceptions=True)
            
            # Log results
            success_count = sum(1 for result in results if result is True)
            total_count = len(tasks)
            logger.info(f"Email notifications: {success_count}/{total_count} sent successfully")
            
            return True
        except Exception as e:
            logger.error(f"Failed to send registration notifications: {str(e)}")
            return False

    @staticmethod
    async def send_email_verification_async(to_email: str, verification_link: str) -> bool:
        """Send a Firebase email-verification link. Returns True when sent."""
        link = html.escape(verification_link, quote=True)
        subject = "Verify your EPSA email address"
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <p>Please confirm that this email address belongs to you.</p>
            <p><a href="{link}">Verify my email</a></p>
            <p>If you did not sign up for EPSA, you can ignore this email.</p>
        </body>
        </html>
        """
        plain_content = (
            "Please confirm that this email address belongs to you.\n\n"
            f"Verify: {verification_link}\n\n"
            "If you did not sign up for EPSA, you can ignore this email.\n"
        )
        return await EmailService.send_email_async(to_email, subject, html_content, plain_content)

    @staticmethod
    async def send_org_join_request_email_async(
        admin_email: str,
        org_name: str,
        user_email: str,
        user_name: str,
        requested_at_utc: Optional[str] = None,
        action_hint_url: Optional[str] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
    ):
        """
        Notify org admin that a user registered and is pending approval.
        """
        when = requested_at_utc or datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S UTC")
        action_line_html = (
            f'<p><strong>Next step:</strong> Review this request in your EPSA organization admin page.</p>'
            + (f'<p><a href="{action_hint_url}">Open EPSA</a></p>' if action_hint_url else "")
        )
        action_line_plain = (
            "Next step: Review this request in your EPSA organization admin page.\n"
            + (f"Open: {action_hint_url}\n" if action_hint_url else "")
        )

        subject = f"New user pending approval for {org_name}"

        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #111827; color: white; padding: 16px 20px; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .box {{ background-color: white; padding: 16px; border-radius: 6px; margin: 12px 0; }}
                .muted {{ color: #6b7280; font-size: 12px; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h2>Organization member request</h2>
                </div>
                <div class="content">
                    <p>A new user registered using an email that matches your organization.</p>
                    <div class="box">
                        <p><strong>Organization:</strong> {org_name}</p>
                        <p><strong>User name:</strong> {user_name}</p>
                        <p><strong>User email:</strong> {user_email}</p>
                        <p class="muted">Requested at: {when}</p>
                    </div>
                    {action_line_html}
                    <p>If you recognize this person, approve them as a member. Otherwise, reject the request.</p>
                </div>
                <div class="content muted">
                    <p>&copy; 2024 EPSA Platform</p>
                </div>
            </div>
        </body>
        </html>
        """

        plain_content = f"""
        Organization Member Request

        A new user registered using an email that matches your organization.

        Organization: {org_name}
        User name: {user_name}
        User email: {user_email}
        Requested at: {when}

        {action_line_plain}
        If you recognize this person, approve them as a member. Otherwise, reject the request.
        """

        return await EmailService.send_email_async(
            admin_email,
            subject,
            html_content,
            plain_content,
            from_email=from_email,
            from_name=from_name,
        )

    @staticmethod
    def send_registration_notification(
        user_email: str,
        user_name: str,
        admin_emails: Optional[str] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
    ):
        """Send registration notification emails (synchronous version for backward compatibility)"""
        try:
            # Send welcome email to user
            EmailService._send_welcome_email(user_email, user_name, from_email=from_email, from_name=from_name)
            
            # Send notification to admin(s) if provided
            if admin_emails:
                # Handle multiple admin emails (comma-separated)
                email_list = [email.strip() for email in admin_emails.split(',') if email.strip()]
                for admin_email in email_list:
                    EmailService._send_admin_notification(admin_email, user_email, user_name, from_email=from_email, from_name=from_name)
            
            return True
        except Exception as e:
            logger.error(f"Failed to send registration notifications: {str(e)}")
            return False

    @staticmethod
    async def _send_welcome_email_async(user_email: str, user_name: str, from_email: Optional[str] = None, from_name: Optional[str] = None):
        """Send welcome email to new user asynchronously"""
        subject = "Welcome to EPSA - Energy Project Siting Assistant!"
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #2563eb; color: white; padding: 20px; text-align: center; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .footer {{ padding: 20px; text-align: center; color: #666; }}
                .button {{ background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>Welcome to EPSA - Energy Project Siting Assistant</h1>
                </div>
                <div class="content">
                    <h2>Hello {user_name}!</h2>
                    <p>Thank you for registering with the Energy Project Siting Assistant (EPSA) platform.</p>
                    <p><strong>Your account has been successfully registered!</strong> Our team will reach out to you shortly to activate your account and provide you with full access to our platform.</p>
                    <p>Once your account is activated, you'll be able to:</p>
                    <ul>
                        <li>Create and manage energy projects</li>
                        <li>Perform comprehensive site analysis and assessments</li>
                        <li><strong>Generate detailed DDR (Due Diligence Reports)</strong></li>
                        <li>Access environmental and regulatory data</li>
                        <li>Utilize advanced mapping and geoprocessing tools</li>
                    </ul>
                    <p>We're excited to have you join our platform and look forward to supporting your energy project development needs.</p>
                    <p>If you have any questions or need immediate assistance, please don't hesitate to contact our support team.</p>
                </div>
                <div class="footer">
                    <p>&copy; 2024 EPSA Platform. All rights reserved.</p>
                    <p>Contact us: <a href="mailto:support@epsa.app">support@epsa.app</a></p>
                </div>
            </div>
        </body>
        </html>
        """
        
        plain_content = f"""
        Welcome to EPSA - Energy Project Siting Assistant!
        
        Hello {user_name}!
        
        Thank you for registering with the Energy Project Siting Assistant (EPSA) platform.
        
        Your account has been successfully registered! Our team will reach out to you shortly to activate your account and provide you with full access to our platform.
        
        Once your account is activated, you'll be able to:
        - Create and manage energy projects
        - Perform comprehensive site analysis and assessments
        - Generate detailed DDR (Due Diligence Reports)
        - Access environmental and regulatory data
        - Utilize advanced mapping and geoprocessing tools
        
        We're excited to have you join our platform and look forward to supporting your energy project development needs.
        
        If you have any questions or need immediate assistance, please don't hesitate to contact our support team at support@epsa.app.
        
        Best regards,
        EPSATeam
        """
        
        return await EmailService.send_email_async(user_email, subject, html_content, plain_content, from_email=from_email, from_name=from_name)

    @staticmethod
    def _send_welcome_email(user_email: str, user_name: str, from_email: Optional[str] = None, from_name: Optional[str] = None):
        """Send welcome email to new user"""
        subject = "Welcome to EPSA - Energy Project Siting Assistant!"
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #2563eb; color: white; padding: 20px; text-align: center; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .footer {{ padding: 20px; text-align: center; color: #666; }}
                .button {{ background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>Welcome to EPSA - Energy Project Siting Assistant</h1>
                </div>
                <div class="content">
                    <h2>Hello {user_name}!</h2>
                    <p>Thank you for registering with the Energy Project Siting Assistant (EPSA) platform.</p>
                    <p><strong>Your account has been successfully registered!</strong> Our team will reach out to you shortly to activate your account and provide you with full access to our platform.</p>
                    <p>Once your account is activated, you'll be able to:</p>
                    <ul>
                        <li>Create and manage energy projects</li>
                        <li>Perform comprehensive site analysis and assessments</li>
                        <li><strong>Generate detailed DDR (Due Diligence Reports)</strong></li>
                        <li>Access environmental and regulatory data</li>
                        <li>Utilize advanced mapping and geoprocessing tools</li>
                    </ul>
                    <p>We're excited to have you join our platform and look forward to supporting your energy project development needs.</p>
                    <p>If you have any questions or need immediate assistance, please don't hesitate to contact our support team.</p>
                </div>
                <div class="footer">
                    <p>&copy; 2024 EPSA Platform. All rights reserved.</p>
                    <p>Contact us: <a href="mailto:support@epsa.app">support@epsa.app</a></p>
                </div>
            </div>
        </body>
        </html>
        """
        
        plain_content = f"""
        Welcome to EPSA - Energy Project Siting Assistant!
        
        Hello {user_name}!
        
        Thank you for registering with the Energy Project Siting Assistant (EPSA) platform.
        
        Your account has been successfully registered! Our team will reach out to you shortly to activate your account and provide you with full access to our platform.
        
        Once your account is activated, you'll be able to:
        - Create and manage energy projects
        - Perform comprehensive site analysis and assessments
        - Generate detailed DDR (Due Diligence Reports)
        - Access environmental and regulatory data
        - Utilize advanced mapping and geoprocessing tools
        
        We're excited to have you join our platform and look forward to supporting your energy project development needs.
        
        If you have any questions or need immediate assistance, please don't hesitate to contact our support team at support@epsa.app.
        
        Best regards,
        EPSA Platform Team
        """
        
        return EmailService.send_email(user_email, subject, html_content, plain_content, from_email=from_email, from_name=from_name)

    @staticmethod
    async def _send_admin_notification_async(admin_email: str, user_email: str, user_name: str, from_email: Optional[str] = None, from_name: Optional[str] = None):
        """Send notification to admin about new user registration asynchronously"""
        subject = "New User Registration - EPSA - Energy Project Siting Assistant"
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #059669; color: white; padding: 20px; text-align: center; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .user-info {{ background-color: white; padding: 15px; border-radius: 5px; margin: 15px 0; }}
                .footer {{ padding: 20px; text-align: center; color: #666; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>New User Registration</h1>
                </div>
                <div class="content">
                    <h2>New User Alert</h2>
                    <p>A new user has registered on the EPSA - Energy Project Siting Assistant.</p>
                    <div class="user-info">
                        <h3>User Details:</h3>
                        <p><strong>Name:</strong> {user_name}</p>
                        <p><strong>Email:</strong> {user_email}</p>
                        <p><strong>Registration Time:</strong> {datetime.now().strftime("%Y-%m-%d %H:%M:%S UTC")}</p>
                    </div>
                    <p>You may want to review the user's account and assign appropriate permissions if needed.</p>
                </div>
                <div class="footer">
                    <p>&copy; 2024 EPSA Platform. All rights reserved.</p>
                </div>
            </div>
        </body>
        </html>
        """
        
        plain_content = f"""
        New User Registration - EPSA - Energy Project Siting Assistant
        
        A new user has registered on the EPSA - Energy Project Siting Assistant.
        
        User Details:
        Name: {user_name}
        Email: {user_email}
        Registration Time: {datetime.now().strftime("%Y-%m-%d %H:%M:%S UTC")}
        
        You may want to review the user's account and assign appropriate permissions if needed.
        
        EPSA Platform Admin System
        """
        
        return await EmailService.send_email_async(admin_email, subject, html_content, plain_content, from_email=from_email, from_name=from_name)

    @staticmethod
    def _send_admin_notification(admin_email: str, user_email: str, user_name: str, from_email: Optional[str] = None, from_name: Optional[str] = None):
        """Send notification to admin about new user registration"""
        subject = "New User Registration - EPSA - Energy Project Siting Assistant"
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #059669; color: white; padding: 20px; text-align: center; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .user-info {{ background-color: white; padding: 15px; border-radius: 5px; margin: 15px 0; }}
                .footer {{ padding: 20px; text-align: center; color: #666; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>New User Registration</h1>
                </div>
                <div class="content">
                    <h2>New User Alert</h2>
                    <p>A new user has registered on the EPSA - Energy Project Siting Assistant.</p>
                    <div class="user-info">
                        <h3>User Details:</h3>
                        <p><strong>Name:</strong> {user_name}</p>
                        <p><strong>Email:</strong> {user_email}</p>
                        <p><strong>Registration Time:</strong> {datetime.now().strftime("%Y-%m-%d %H:%M:%S UTC")}</p>
                    </div>
                    <p>You may want to review the user's account and assign appropriate permissions if needed.</p>
                </div>
                <div class="footer">
                    <p>&copy; 2024 EPSA Platform. All rights reserved.</p>
                </div>
            </div>
        </body>
        </html>
        """
        
        plain_content = f"""
        New User Registration - EPSA - Energy Project Siting Assistant
        
        A new user has registered on the EPSA - Energy Project Siting Assistant.
        
        User Details:
        Name: {user_name}
        Email: {user_email}
        Registration Time: {datetime.now().strftime("%Y-%m-%d %H:%M:%S UTC")}
        
        You may want to review the user's account and assign appropriate permissions if needed.
        
        EPSA Platform Admin System
        """
        
        return EmailService.send_email(admin_email, subject, html_content, plain_content, from_email=from_email, from_name=from_name)

    @staticmethod
    async def send_user_approval_email_async(
        user_email: str,
        user_name: str,
        organization_name: Optional[str] = None,
        role: Optional[str] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
    ):
        """Send account approval/activation email to user asynchronously"""
        subject = "Your EPSA Account Has Been Activated!"
        
        role_display = role.replace("_", " ").title() if role else "Member"
        org_text = f" at {organization_name}" if organization_name else ""
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #10b981; color: white; padding: 20px; text-align: center; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .info-box {{ background-color: white; padding: 15px; border-radius: 5px; margin: 15px 0; border-left: 4px solid #10b981; }}
                .footer {{ padding: 20px; text-align: center; color: #666; }}
                .button {{ background-color: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block; margin: 15px 0; }}
                .success-icon {{ font-size: 48px; text-align: center; margin: 20px 0; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>🎉 Account Activated!</h1>
                </div>
                <div class="content">
                    <h2>Great news, {user_name}!</h2>
                    <p>Your EPSA (Energy Project Siting Assistant) account has been successfully activated and is now ready to use.</p>
                    
                    <div class="info-box">
                        <h3>Your Account Details:</h3>
                        <p><strong>Email:</strong> {user_email}</p>
                        <p><strong>Role:</strong> {role_display}</p>
                        {f'<p><strong>Organization:</strong> {organization_name}</p>' if organization_name else ''}
                    </div>
                    
                    <p><strong>You now have full access to:</strong></p>
                    <ul>
                        <li>Create and manage energy projects</li>
                        <li>Perform comprehensive site analysis and assessments</li>
                        <li>Generate detailed DDR (Due Diligence Reports)</li>
                        <li>Access environmental and regulatory data</li>
                        <li>Utilize advanced mapping and geoprocessing tools</li>
                        <li>Collaborate with your team{org_text}</li>
                    </ul>
                    
                    <div style="text-align: center;">
                        <a href="https://epsa.app/map" class="button">Access Your Account</a>
                    </div>
                    
                    <p>If you have any questions or need assistance getting started, please don't hesitate to reach out to our support team.</p>
                    
                    <p>We're excited to support your energy project development needs!</p>
                </div>
                <div class="footer">
                    <p>&copy; 2024 EPSA Platform. All rights reserved.</p>
                    <p>Contact us: <a href="mailto:support@epsa.app">support@epsa.app</a></p>
                </div>
            </div>
        </body>
        </html>
        """
        
        plain_content = f"""
        Account Activated - EPSA - Energy Project Siting Assistant
        
        Great news, {user_name}!
        
        Your EPSA (Energy Project Siting Assistant) account has been successfully activated and is now ready to use.
        
        Your Account Details:
        Email: {user_email}
        Role: {role_display}
        {'Organization: ' + organization_name if organization_name else ''}
        
        You now have full access to:
        - Create and manage energy projects
        - Perform comprehensive site analysis and assessments
        - Generate detailed DDR (Due Diligence Reports)
        - Access environmental and regulatory data
        - Utilize advanced mapping and geoprocessing tools
        - Collaborate with your team{org_text}
        
        Access your account at: https://epsa.app/map
        
        If you have any questions or need assistance getting started, please don't hesitate to reach out to our support team at support@epsa.app.
        
        We're excited to support your energy project development needs!
        
        Best regards,
        EPSA Platform Team
        """
        
        return await EmailService.send_email_async(user_email, subject, html_content, plain_content, from_email=from_email, from_name=from_name)

    @staticmethod
    def send_user_approval_email(
        user_email: str,
        user_name: str,
        organization_name: Optional[str] = None,
        role: Optional[str] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
    ):
        """Send account approval/activation email to user (synchronous version)"""
        subject = "Your EPSA Account Has Been Activated!"
        
        role_display = role.replace("_", " ").title() if role else "Member"
        org_text = f" at {organization_name}" if organization_name else ""
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <style>
                body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background-color: #10b981; color: white; padding: 20px; text-align: center; }}
                .content {{ padding: 20px; background-color: #f9f9f9; }}
                .info-box {{ background-color: white; padding: 15px; border-radius: 5px; margin: 15px 0; border-left: 4px solid #10b981; }}
                .footer {{ padding: 20px; text-align: center; color: #666; }}
                .button {{ background-color: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block; margin: 15px 0; }}
                .success-icon {{ font-size: 48px; text-align: center; margin: 20px 0; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>🎉 Account Activated!</h1>
                </div>
                <div class="content">
                    <h2>Great news, {user_name}!</h2>
                    <p>Your EPSA (Energy Project Siting Assistant) account has been successfully activated and is now ready to use.</p>
                    
                    <div class="info-box">
                        <h3>Your Account Details:</h3>
                        <p><strong>Email:</strong> {user_email}</p>
                        <p><strong>Role:</strong> {role_display}</p>
                        {f'<p><strong>Organization:</strong> {organization_name}</p>' if organization_name else ''}
                    </div>
                    
                    <p><strong>You now have full access to:</strong></p>
                    <ul>
                        <li>Create and manage energy projects</li>
                        <li>Perform comprehensive site analysis and assessments</li>
                        <li>Generate detailed DDR (Due Diligence Reports)</li>
                        <li>Access environmental and regulatory data</li>
                        <li>Utilize advanced mapping and geoprocessing tools</li>
                        <li>Collaborate with your team{org_text}</li>
                    </ul>
                    
                    <div style="text-align: center;">
                        <a href="https://epsa.app/map" class="button">Access Your Account</a>
                    </div>
                    
                    <p>If you have any questions or need assistance getting started, please don't hesitate to reach out to our support team.</p>
                    
                    <p>We're excited to support your energy project development needs!</p>
                </div>
                <div class="footer">
                    <p>&copy; 2024 EPSA Platform. All rights reserved.</p>
                    <p>Contact us: <a href="mailto:support@epsa.app">support@epsa.app</a></p>
                </div>
            </div>
        </body>
        </html>
        """
        
        plain_content = f"""
        Account Activated - EPSA - Energy Project Siting Assistant
        
        Great news, {user_name}!
        
        Your EPSA (Energy Project Siting Assistant) account has been successfully activated and is now ready to use.
        
        Your Account Details:
        Email: {user_email}
        Role: {role_display}
        {'Organization: ' + organization_name if organization_name else ''}
        
        You now have full access to:
        - Create and manage energy projects
        - Perform comprehensive site analysis and assessments
        - Generate detailed DDR (Due Diligence Reports)
        - Access environmental and regulatory data
        - Utilize advanced mapping and geoprocessing tools
        - Collaborate with your team{org_text}
        
        Access your account at: https://epsa.app/map
        
        If you have any questions or need assistance getting started, please don't hesitate to reach out to our support team at support@epsa.app.
        
        We're excited to support your energy project development needs!
        
        Best regards,
        EPSA Platform Team
        """
        
        return EmailService.send_email(user_email, subject, html_content, plain_content, from_email=from_email, from_name=from_name)