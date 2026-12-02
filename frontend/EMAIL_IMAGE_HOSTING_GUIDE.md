# Email Image Hosting Guide

## Problem
Images in emails need to be publicly accessible. The following **will NOT work**:
- ❌ SharePoint authenticated links (require login)
- ❌ OneDrive shared links (require authentication)
- ⚠️ Base64 embedded images (work in Gmail, poor support in Outlook Desktop)

## Solutions

### Option 1: Host on Your Own Domain (Recommended)
Upload images to your website and use direct URLs:
```
https://epsa.app/email-assets/updates/image-2024-10-03.png
```

**Pros:**
- Full control
- Best compatibility
- Professional URLs
- No external dependencies

**Cons:**
- Need to set up hosting
- Need to manage files

### Option 2: AWS S3 / DigitalOcean Spaces
Use cloud storage with public URLs:
```
https://epsa-assets.s3.amazonaws.com/email-updates/image.png
```

**Pros:**
- Scalable
- Reliable
- Easy to use
- Good for large files

**Cons:**
- Costs money (minimal)
- Need to configure

### Option 3: Image CDN Services
Use services like:
- [Cloudinary](https://cloudinary.com/) (free tier available)
- [ImgIx](https://imgix.com/)
- [ImageKit](https://imagekit.io/)

**Pros:**
- Automatic optimization
- Fast delivery (CDN)
- Image transformations
- Free tiers available

**Cons:**
- External dependency
- May have limits

### Option 4: GitHub/GitLab Assets
For static images, commit to your repo and use raw URLs:
```
https://raw.githubusercontent.com/yourusername/epsa-assets/main/email/image.png
```

**Pros:**
- Free
- Version controlled
- Simple

**Cons:**
- Not ideal for frequently changing images
- GitHub not designed for image hosting
- No image processing

## Best Practices

### Image Optimization
1. **Resize before uploading** - Email images should be:
   - Width: 600px max (email content width)
   - File size: Under 100KB each
   - Total email size: Under 200KB

2. **Compress images**:
   - Use [TinyPNG](https://tinypng.com/) for PNG
   - Use [JPEG Optimizer](https://www.jpeg.io/) for JPG
   - Save screenshots at 70-80% quality

3. **Use appropriate formats**:
   - **PNG**: Logos, icons, text-heavy images
   - **JPG**: Photos, screenshots
   - **Avoid GIF** unless animated (use sparingly)

### Email Client Compatibility

#### Works Everywhere ✅
```html
<img src="https://yourdomain.com/image.png" alt="Description" style="max-width: 100%; height: auto; display: block;" />
```

#### Outlook-Specific Issues
- Outlook Desktop blocks images by default (user must enable)
- Outlook doesn't support: background images, CSS animations
- Always provide `alt` text for blocked images

### HTML Template for Images

```html
<!-- Responsive image with fallback -->
<img 
  src="https://yourdomain.com/image.png" 
  alt="Descriptive text shown when images are blocked"
  style="max-width: 100%; height: auto; display: block; margin: 16px auto; border-radius: 8px;"
  width="600"
/>
```

## Quick Implementation

### For EPSA Platform

1. **Create assets folder in your backend:**
   ```
   EPSA-Backend/app/static/email-assets/
   ```

2. **Serve static files** (already configured in FastAPI)

3. **Upload images via admin panel** (future feature)

4. **Use URLs in emails:**
   ```
   https://epsa.app/backend/static/email-assets/update-image.png
   ```

## Current Rich Text Editor

The editor supports **4 ways to insert images**:

### 1. Copy/Paste (Currently uses Base64)
- Works in Gmail ✅
- Limited support in Outlook ⚠️

### 2. Drag & Drop (Currently uses Base64)
- Works in Gmail ✅
- Limited support in Outlook ⚠️

### 3. File Upload (Currently uses Base64)
- Works in Gmail ✅
- Limited support in Outlook ⚠️

### 4. From URL (Use this for now!) ✅
- **Best compatibility**
- Works in all email clients
- Requires publicly hosted images

## Recommendation

**For now:** Use the "From URL" option with publicly accessible image URLs.

**For production:** Set up proper image hosting on your domain (Option 1) for best results.

## Testing

Always test emails in:
- ✅ Gmail (web)
- ✅ Outlook (desktop app)
- ✅ Outlook.com (web)
- ✅ Apple Mail
- ✅ Mobile clients (iOS Mail, Gmail app)

---

**Status:** Image hosting can be URLs for now. Base64 works in Gmail but not Outlook Desktop.

