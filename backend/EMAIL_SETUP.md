# Email Notification Setup Guide

## Overview
Email notifications are now configured to send when new users register on the EPSA platform. This includes:
- Welcome email to the new user
- Admin notification about the new registration

## Environment Variables

Add these environment variables to your `.env` file:

```bash
# Email Configuration (Office 365 Compatible)
SMTP_SERVER=smtp.office365.com
SMTP_PORT=587
EMAIL_USER=your_email@yourdomain.com
EMAIL_PASS=your_password
FROM_NAME=EPSA Platform
ADMIN_EMAIL=support@epsa.app
```

## Email Provider Setup

### Office 365/Outlook Setup (Current Configuration)
1. Use your Office 365 or Outlook.com email address
2. For Office 365 accounts with MFA enabled:
   - Generate an App Password in your Microsoft account security settings
   - Use the app password as `EMAIL_PASS`
3. For regular Outlook accounts:
   - Use your regular email password as `EMAIL_PASS`

### Other SMTP Providers
- **Gmail**: `smtp.gmail.com:587` (requires app password)
- **Yahoo**: `smtp.mail.yahoo.com:587`
- **SendGrid**: `smtp.sendgrid.net:587`
- **Mailgun**: `smtp.mailgun.org:587`

## Email Templates

The system sends two types of emails:

### 1. Welcome Email (to new user)
- Subject: "Welcome to EPSA Platform!"
- Contains platform overview and features
- Professional HTML template with EPSA branding

### 2. Admin Notification (to admins)
- Subject: "New User Registration - EPSA Platform"
- Contains user details and registration timestamp
- Sent to all emails specified in `ADMIN_EMAIL` (comma-separated for multiple admins)

## How It Works

1. When `UserService.create_user()` is called:
   - User is created in Firebase Auth
   - User data is stored in Firestore
   - **Email notifications are sent in background (non-blocking)**
   - API responds immediately without waiting for emails
   - If email fails, user creation still succeeds

2. Background email processing:
   - **All emails are sent asynchronously and concurrently**
   - Welcome email and admin notifications sent simultaneously
   - Uses asyncio tasks for optimal performance
   - Zero impact on user registration response time

3. Email sending is handled by `EmailService` which:
   - Uses SMTP with TLS encryption
   - Supports both HTML and plain text emails
   - Logs success/failure for monitoring
   - Handles failures gracefully without affecting user experience

## Testing

To test email functionality:

1. Set up environment variables
2. Register a new user through the API
3. **API should respond immediately** (under 1-2 seconds)
4. Check both user and admin inboxes (emails should arrive within 30 seconds)
5. Monitor logs for any email errors

## Performance Benefits

### Before (Blocking Email):
- User registration: 5-15 seconds ⏳
- Single-threaded email sending
- Poor user experience with loading delays

### After (Background Email):
- User registration: 1-2 seconds ⚡
- Concurrent email sending (all emails at once)
- Instant API response
- Better user experience

## Troubleshooting

### Common Issues

1. **Authentication Failed**
   - Check username/password
   - For Gmail, ensure you're using App Password, not regular password

2. **Connection Timeout**
   - Verify SMTP server and port
   - Check firewall settings

3. **Emails Not Received**
   - Check spam folders
   - Verify email addresses are correct
   - Check email provider logs

### Logs
Email sending logs are available in the application logs:
- Success: `Email sent successfully to {email}`
- Failure: `Failed to send email to {email}: {error}`

## Security Notes

- Use App Passwords instead of regular passwords
- Store credentials in environment variables, not code
- Consider using dedicated email service for production
- Monitor email sending for abuse prevention 