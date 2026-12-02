# Rich Text Editor Implementation Guide

## Overview
The Admin Send Updates page now features a powerful rich text editor built with **Tiptap**, providing comprehensive formatting, image insertion, and link management capabilities.

## Features Implemented

### 📝 Text Formatting
- **Bold** (Ctrl+B)
- *Italic* (Ctrl+I)
- <u>Underline</u> (Ctrl+U)
- ~~Strikethrough~~
- `Code` formatting

### 📑 Headings
- Heading 1 (H1)
- Heading 2 (H2)
- Heading 3 (H3)

### 📋 Lists
- Bullet lists
- Numbered lists
- Blockquotes

### 🎨 Styling
- Text alignment (left, center, right, justify)
- Text color picker (15 preset colors)
- Text highlighting (10 preset colors)
- Custom colors support

### 🔗 Media
- **Link insertion** - Add hyperlinks with custom URLs
- **Image insertion** - Multiple ways to add images:
  - 📋 **Copy/Paste** - Copy an image and paste directly (Ctrl+V)
  - 🖱️ **Drag & Drop** - Drag images from your file explorer into the editor
  - 📁 **File Upload** - Click to browse and select from your computer
  - 🔗 **URL** - Insert images from web URLs
- Horizontal rules/dividers

### ⏮️ Editor Controls
- Undo (Ctrl+Z)
- Redo (Ctrl+Shift+Z)
- Keyboard shortcuts support

## Component Location
```
EPSA-Web-Client/src/components/RichTextEditor.tsx
```

## Usage Example

```tsx
import RichTextEditor from "@/components/RichTextEditor";

function MyComponent() {
  const [content, setContent] = useState("");

  return (
    <RichTextEditor 
      content={content}
      onChange={setContent}
      placeholder="Start typing..."
    />
  );
}
```

## Email Output
The editor outputs clean HTML that is:
- ✅ Compatible with email clients
- ✅ Includes inline styles for images and links
- ✅ Properly formatted for both HTML and plain text fallback
- ✅ Responsive and mobile-friendly

## Dependencies Installed
- `@tiptap/react` - Core React integration
- `@tiptap/starter-kit` - Essential extensions bundle
- `@tiptap/extension-image` - Image support
- `@tiptap/extension-link` - Link support
- `@tiptap/extension-underline` - Underline formatting
- `@tiptap/extension-text-align` - Text alignment
- `@tiptap/extension-color` - Text color
- `@tiptap/extension-text-style` - Text styling
- `@tiptap/extension-highlight` - Text highlighting
- `@tiptap/extension-placeholder` - Placeholder text

## Styling
Custom CSS styles have been added to `index.css` to ensure:
- Proper rendering of all HTML elements
- Dark mode support
- Consistent typography
- Beautiful code blocks and quotes

## Future Enhancements (Optional)
Consider adding these features if needed:
1. **File upload for images** - Direct image upload instead of URL only
2. **Tables** - Add table support for structured data
3. **Emojis picker** - Built-in emoji selector
4. **Mentions** - User/organization mentions with autocomplete
5. **Templates** - Pre-built email templates
6. **HTML source view** - Toggle between visual and HTML editing
7. **Font family selector** - Different font options
8. **Font size controls** - Granular size adjustments
9. **Video embeds** - YouTube, Vimeo support
10. **Attachment support** - File attachments in emails

## Tips for Users
1. **Adding Links**: Select text first, then click the link icon
2. **Images** - Multiple easy ways:
   - **Paste**: Copy any image (from browser, screenshot tool, etc.) and press Ctrl+V in the editor
   - **Drag & Drop**: Drag images from your computer directly into the editor
   - **Upload**: Click the image icon and choose "Upload File" to browse your computer
   - **URL**: Use the "From URL" option for web-hosted images
3. **Formatting**: Use the toolbar or keyboard shortcuts for faster editing
4. **Preview**: The editor shows a WYSIWYG preview of the final email
5. **Colors**: Click the "A" button for text colors, highlighter for backgrounds

## Technical Notes
- The editor converts content to HTML format automatically
- Plain text fallback is generated for email clients that don't support HTML
- All styles are inline for maximum email client compatibility
- The component is fully controlled (content managed via props)
- Editor state persists between re-renders
- **Images are embedded as base64** - No external hosting required!
  - Pasted/uploaded images are converted to base64 data URIs
  - Works in emails without needing external image hosting
  - Images are embedded directly in the HTML output
- **Clipboard integration** - Automatically detects and handles image paste events
- **Drag & drop support** - Seamlessly handles file drops with position awareness

