# User Approval Email Feature

## Overview
This feature allows administrators to automatically send an activation/approval email to users when they approve their account by assigning a role and organization in the Admin Panel.

## What Changed

### Backend Changes

#### 1. Email Service (`app/services/email_service.py`)
Added two new methods for sending user approval emails:

- `send_user_approval_email_async()` - Asynchronous version
- `send_user_approval_email()` - Synchronous version

These methods send a beautifully formatted email to users containing:
- Welcome message with account activation notification
- User's assigned role and organization
- List of platform features they can now access
- Direct link to access the platform
- Support contact information

#### 2. User Endpoints (`app/api/v1/endpoints/user.py`)
Added a new endpoint:

**POST `/api/v1/user/send-approval-email`**

- Requires super admin authentication
- Accepts: `{ user_id: string, send_email: boolean }`
- Fetches user details from Firestore
- Sends approval email in background task
- Returns: Status and user email confirmation

#### 3. API Router (`app/api/v1/api.py`)
- Enabled the user router (was previously commented out)
- Now includes user endpoints at `/api/v1/user`

### Frontend Changes

#### Admin Users Page (`EPSA-Web-Client/src/pages/AdminUsersPage.tsx`)

**UserDetailDialog Component Updates:**

1. **New State:**
   - `sendApprovalEmail` - Checkbox state for sending approval email
   - Access to `getToken()` from auth context

2. **Smart Auto-Check Feature:**
   - Automatically checks the "Send activation email" checkbox when:
     - User status is changed to 'active' AND
     - User has a role assigned AND
     - User has an organization assigned AND
     - User was previously not active

3. **Email Sending Logic:**
   - When admin clicks "Save" with the checkbox checked:
     - First updates user in Firestore
     - Then calls the backend API to send approval email
     - Shows success/warning toast messages
     - Continues even if email fails (non-blocking)

4. **UI Enhancement:**
   - Added a highlighted checkbox section with green background
   - Clear label: "Send activation email to user"
   - Visible and accessible in the edit user dialog

## User Flow

### Admin Workflow
1. Admin opens the Admin Panel → Users page
2. Clicks "Edit" on a user (typically a new user with no role/org)
3. Assigns:
   - Role (e.g., "Member", "Org Admin")
   - Organization
   - Status: "Active"
4. The "Send activation email" checkbox is **automatically checked**
5. Admin clicks "Save"
6. System updates the user AND sends the activation email instantly
7. Toast notifications confirm both actions

### User Experience
1. User receives an email: "Your EPSA Account Has Been Activated!"
2. Email contains:
   - Personalized greeting
   - Account details (role, organization)
   - List of available features
   - "Access Your Account" button linking to the platform
   - Support contact information
3. User can immediately log in and start using the platform

## Benefits

### Before This Feature
❌ Admin had to:
1. Update user role and organization
2. Navigate to "Send Updates" page
3. Search for the user
4. Select the user
5. Compose and send a custom email
6. **Total: 5+ steps, very manual**

### After This Feature
✅ Admin only needs to:
1. Update user role and organization
2. Click "Save" (with auto-checked email option)
3. **Total: 2 steps, automated**

**Time saved: ~80%** per user approval

## Technical Details

### Email Template Features
- Responsive HTML design
- Professional styling with brand colors
- Mobile-friendly layout
- Plain text fallback for email clients that don't support HTML
- Proper email headers (Reply-To, List-Unsubscribe, etc.)

### Security
- Endpoint protected by `check_superadmin` dependency
- Requires valid JWT token
- Only super admins can send approval emails

### Performance
- Email sent as background task (non-blocking)
- Uses async/await for better concurrency
- Doesn't slow down user updates
- Graceful error handling if email fails

### Error Handling
- User update succeeds even if email fails
- Clear error messages in logs
- Toast notifications inform admin of email status
- No data loss if email service is unavailable

## Configuration

### Required Environment Variables
```env
SMTP_SERVER=smtp.hostinger.com
SMTP_PORT=465
EMAIL_USER=your-email@domain.com
EMAIL_PASS=your-password
FROM_EMAIL=updates@epsa.app (optional, defaults to EMAIL_USER)
FROM_NAME=EPSA - Energy Project Siting Assistant
```

### Frontend Configuration
```env
VITE_API_BASE_URL=https://your-api-domain.com
```

## Testing

### Manual Testing Steps
1. **Create a test user** (or use existing user without role/org)
2. **Log in as super admin**
3. **Navigate to:** Admin Panel → Users
4. **Search for the test user**
5. **Click "Edit"**
6. **Set:**
   - Role: "Member"
   - Status: "Active"
   - Organization: Select any organization
7. **Verify:** "Send activation email" checkbox is auto-checked
8. **Click "Save"**
9. **Verify success messages:**
   - "User updated successfully"
   - "Approval email sent to user"
10. **Check email inbox** for the test user
11. **Verify email received** with correct details

### Backend Testing
```bash
# Test the endpoint directly
curl -X POST \
  https://your-api-domain.com/api/v1/user/send-approval-email \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "test-user-id",
    "send_email": true
  }'
```

## Troubleshooting

### Email Not Sent
1. Check SMTP credentials in environment variables
2. Verify EMAIL_USER and EMAIL_PASS are correct
3. Check backend logs for email errors
4. Ensure SMTP port (465) is not blocked by firewall

### Checkbox Not Auto-Checking
1. Verify user status is changing from non-active to active
2. Ensure role and organization are both being set
3. Check browser console for React errors

### API Endpoint Not Found
1. Verify user router is enabled in `api.py`
2. Check backend is running
3. Verify VITE_API_BASE_URL is correct

## Future Enhancements

Potential improvements:
- [ ] Email template customization in admin panel
- [ ] Email preview before sending
- [ ] Bulk user approval with batch emails
- [ ] Email delivery status tracking
- [ ] Resend email option for failed deliveries
- [ ] Custom email templates per organization
- [ ] Schedule emails for specific time
- [ ] Email analytics (open rates, clicks)

## Related Files

### Backend
- `app/services/email_service.py` - Email templates and sending logic
- `app/api/v1/endpoints/user.py` - User management endpoints
- `app/api/v1/api.py` - API router configuration
- `app/api/dependencies.py` - Super admin check

### Frontend
- `src/pages/AdminUsersPage.tsx` - User management UI
- `src/contexts/auth-context.tsx` - Authentication context

## Support

For questions or issues, contact:
- Email: support@epsa.app
- Platform: https://epsa.app/map

---

**Created:** October 2024  
**Last Updated:** October 2024  
**Version:** 1.0.0

