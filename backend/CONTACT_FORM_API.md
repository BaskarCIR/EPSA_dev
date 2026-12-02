# Contact Form API Implementation

## Overview

This document describes the implementation of the contact form backend API for the EPSA landing page.

## API Endpoint

### POST `/api/v1/contact/submit`

Handles contact form submissions and sends email notifications to administrators and confirmation emails to users.

## Request Format

```json
{
  "firstName": "string (required)",
  "lastName": "string (required)", 
  "email": "string (required, valid email)",
  "company": "string (optional)",
  "message": "string (required)"
}
```

## Response Format

### Success Response (200)
```json
{
  "success": true,
  "message": "Thank you for your message. We'll get back to you within 24-48 hours."
}
```

### Error Response (400/500)
```json
{
  "detail": "Error message describing what went wrong"
}
```

## Features

### 1. Email Notifications
- **Admin Notification**: Sends detailed HTML email to all configured admin emails
- **User Confirmation**: Sends confirmation email to the user who submitted the form
- **Professional Styling**: Both emails use branded HTML templates with EPSA styling

### 2. Validation
- Validates required fields (firstName, lastName, email, message)
- Email format validation using Pydantic EmailStr
- Server-side validation to prevent spam and ensure data quality

### 3. Error Handling
- Comprehensive error logging
- Graceful handling of email service failures
- User-friendly error messages

## Configuration

### Environment Variables

The following environment variables need to be configured for email functionality:

```bash
# Email Settings (Office 365 compatible)
SMTP_SERVER=smtp.office365.com
SMTP_PORT=587
EMAIL_USER=your-email@domain.com
EMAIL_PASS=your-email-password
FROM_NAME=EPSA Platform
ADMIN_EMAIL=support@epsa.app
```

### Email Templates

The API generates two types of emails:

1. **Admin Notification Email**: Contains all form data in a professional format
2. **User Confirmation Email**: Thanks the user and provides next steps

## Frontend Integration

The frontend JavaScript handles:
- Form submission via AJAX
- Loading states and user feedback
- Form validation
- Success/error notifications
- Form reset after successful submission

## Testing

Use the provided test script to verify the API:

```bash
python test_contact_api.py
```

## Security Considerations

1. **Rate Limiting**: Consider implementing rate limiting to prevent spam
2. **CORS**: Ensure proper CORS configuration for frontend domain
3. **Input Sanitization**: All inputs are validated and sanitized
4. **Email Validation**: Uses Pydantic EmailStr for proper email validation

## Deployment Notes

1. Ensure email credentials are properly configured
2. Test email delivery in staging environment
3. Monitor email delivery logs
4. Consider implementing email queue for high-volume scenarios

## API Documentation

The endpoint is automatically documented by FastAPI and available at:
- `/docs` - Swagger UI documentation
- `/redoc` - ReDoc documentation

## Example Usage

### cURL
```bash
curl -X POST "https://epsa-backend.cleantechir.com/api/v1/contact/submit" \
  -H "Content-Type: application/json" \
  -d '{
    "firstName": "John",
    "lastName": "Doe", 
    "email": "john.doe@example.com",
    "company": "Test Company",
    "message": "I would like to learn more about EPSA."
  }'
```

### JavaScript
```javascript
const response = await fetch('https://epsa-backend.cleantechir.com/api/v1/contact/submit', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    firstName: 'John',
    lastName: 'Doe',
    email: 'john.doe@example.com',
    company: 'Test Company',
    message: 'I would like to learn more about EPSA.'
  })
});

const result = await response.json();
console.log(result);
``` 