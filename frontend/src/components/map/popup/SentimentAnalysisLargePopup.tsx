import React, { useState, useEffect, useMemo } from 'react';
import { X, Smile, Frown, Minus, AlertTriangle, Building2, DollarSign } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ensureSentenceEnding } from '@/utils/textFormatting';

/**
 * Cleans summary text by removing prefixes, leading punctuation, and references section
 */
const cleanSummaryText = (text: string): string => {
  if (!text || typeof text !== 'string') {
    return '';
  }
  
  let cleaned = text;
  
  // Remove "Summary:" prefix if present (case insensitive)
  cleaned = cleaned.replace(/^Summary:\s*/i, '');
  
  // Remove leading short fragments (1-4 characters: letters, numbers, or mixed) 
  // followed by comma, space, or punctuation
  // This handles cases like "di,", "20,", "a,", "2025,", etc.
  cleaned = cleaned.replace(/^[a-zA-Z0-9]{1,4}[\s,.)(\-–—]+\s*/i, '');
  
  // Remove leading punctuation and whitespace (commas, parentheses, periods, etc.)
  cleaned = cleaned.replace(/^[\s,.)(\-–—]+\s*/, '');
  
  // Additional pass: Remove any remaining short word fragments at the start
  // that are followed by comma or punctuation (handles edge cases)
  cleaned = cleaned.replace(/^[a-zA-Z]{1,3}[\s,.)(\-–—]+\s*/i, '');
  
  // Remove everything from "References:" onwards (case insensitive)
  const referencesIndex = cleaned.search(/\n?\s*References:\s*/i);
  if (referencesIndex !== -1) {
    cleaned = cleaned.substring(0, referencesIndex);
  }
  
  cleaned = cleaned.trim();
  if (/,\s*$/.test(cleaned) && !/\d,\s*$/.test(cleaned)) {
    cleaned = cleaned.replace(/,\s*$/, '').trim();
  }
  
  // Capitalize first letter if the text starts with lowercase
  if (cleaned.length > 0 && /^[a-z]/.test(cleaned)) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  
  return ensureSentenceEnding(cleaned);
};

/**
 * Checks if a summary text is valid (has meaningful content)
 */
const isPlaceholderSummary = (text: string): boolean => {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return true;

  // Common "no data" / placeholder patterns that should not be preferred
  const placeholders = [
    'no usable scraped text was available for',
    'usable scraped text was available for',
    'no summary available for this county',
    'no news articles specifically related to',
    'limited data available',
    'sentiment analysis is currently unknown',
  ];

  return placeholders.some((p) => t.includes(p));
};

const isValidSummary = (text: string | null | undefined): boolean => {
  if (!text || typeof text !== 'string') {
    return false;
  }
  const cleaned = text.trim();
  // Consider it valid if it has enough text and is not a placeholder/no-data line
  return cleaned.length >= 10 && !isPlaceholderSummary(cleaned);
};

/**
 * Function to extract title from URL path
 */
const extractTitleFromUrl = (url: string): string | null => {
  if (!url) return null;
  
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    
    // Skip technical paths that don't contain readable titles
    const skipPatterns = [
      /\/bill-search\//i,
      /\/files\/file\//i,
      /\/file\//i,
      /\/text\//i,
      /\/id\//i,
      /\/search\//i,
      /\/api\//i,
      /\/download\//i,
    ];
    
    if (skipPatterns.some(pattern => pattern.test(pathname))) {
      return null;
    }
    
    // Get the last segment of the path (usually the article slug)
    const segments = pathname.split('/').filter(segment => segment.length > 0);
    if (segments.length === 0) return null;
    
    let lastSegment = segments[segments.length - 1];
    
    // Decode URL-encoded strings
    try {
      lastSegment = decodeURIComponent(lastSegment);
    } catch {
      // If decoding fails, use as-is
    }
    
    // Remove file extensions
    let title = lastSegment.replace(/\.(html|htm|php|aspx|jsp|pdf|doc|docx)$/i, '');
    
    // Skip if it's just a number, very short, or looks like a technical identifier
    if (title.length < 15 || 
        /^\d+[a-z]?$/i.test(title) || 
        /^[a-z]\d+$/i.test(title) ||
        /^[a-z]{1,3}\d+[a-z]?$/i.test(title)) {
      return null;
    }
    
    // Skip if it contains mostly numbers and special chars (like "7%20fy25%20trc")
    const alphanumericCount = (title.match(/[a-z0-9]/gi) || []).length;
    if (alphanumericCount < title.length * 0.5) {
      return null;
    }
    
    // Skip if it looks like a filename with underscores and no spaces/hyphens
    if (title.includes('_') && !title.includes('-') && !title.includes(' ')) {
      // Check if it's a readable slug (has multiple words separated by hyphens)
      const hyphenCount = (title.match(/-/g) || []).length;
      if (hyphenCount < 2) {
        return null;
      }
    }
    
    // Replace hyphens and underscores with spaces
    title = title.replace(/[-_]/g, ' ');
    
    // Remove common URL patterns that aren't part of the title
    title = title.replace(/\b(id|text|news|article|page|file|download)\b/gi, '');
    
    // Check if we have enough words to be a meaningful title (at least 3 words)
    const words = title.split(/\s+/).filter(w => w.length > 0);
    if (words.length < 3) {
      return null;
    }
    
    // Capitalize first letter of each word
    title = words
      .map((word, index) => {
        if (word.length === 0) return '';
        // Skip common words that shouldn't be capitalized (except first word)
        const lowerWords = ['a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by'];
        if (index > 0 && lowerWords.includes(word.toLowerCase())) {
          return word.toLowerCase();
        }
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      })
      .join(' ');
    
    // Limit length to reasonable size
    if (title.length > 80) {
      title = title.substring(0, 77) + '...';
    }
    
    return title.trim() || null;
  } catch {
    return null;
  }
};

/**
 * Function to get domain name from URL as fallback for unnamed articles
 */
const getDomainFromUrl = (url: string): string => {
  if (!url) return '';
  try {
    const urlObj = new URL(url);
    const domain = urlObj.hostname.replace('www.', '');
    // Capitalize first letter
    return domain.charAt(0).toUpperCase() + domain.slice(1);
  } catch {
    return '';
  }
};

interface SentimentAnalysisLargePopupProps {
  isOpen: boolean;
  onClose: () => void;
  feature: {
    properties: {
      county_name?: string;
      state_name?: string;
      sentiment?: string;
      summ_6m?: string;
      summ_3m?: string;
      summ_3y?: string;
      url_6m?: string | any[];
      url_3m?: string | any[];
      url_3y?: string | any[];
      noticee?: string;
      content?: string | Record<string, string> | null;
    };
  };
}

const getSentimentConfig = (sentiment: string) => {
  const lower = sentiment.toLowerCase();
  if (lower.startsWith('pos')) {
    return {
      label: 'Supportive',
      icon: <Smile className="w-4 h-4" />,
      bgColor: 'bg-green-100',
      textColor: 'text-green-700',
      borderColor: 'border-green-300',
    };
  } else if (lower.startsWith('neg')) {
    return {
      label: 'Restrictive',
      icon: <Frown className="w-4 h-4" />,
      bgColor: 'bg-red-100',
      textColor: 'text-red-700',
      borderColor: 'border-red-300',
    };
  } else if (lower.startsWith('limit')) {
    return {
      label: 'Limited Data',
      icon: <AlertTriangle className="w-4 h-4" />,
      bgColor: 'bg-gray-100',
      textColor: 'text-gray-700',
      borderColor: 'border-gray-300',
    };
  } else {
    return {
      label: 'Mixed/Neutral',
      icon: <Minus className="w-4 h-4" />,
      bgColor: 'bg-yellow-100',
      textColor: 'text-yellow-700',
      borderColor: 'border-yellow-300',
    };
  }
};

const formatCountyName = (countyName?: string): string => {
  if (!countyName) return '';
  return countyName
    .split('_')
    .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

const formatStateName = (stateName?: string): string => {
  if (!stateName) return '';
  return stateName
    .replace(/[_-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

// Policy Flags keyword detection
const moratoriumKeywords = [
  'moratorium', 'ban', 'pause', 'halt', 'suspension', 'temporary halt', 
  'prohibition', 'restriction', 'freeze', 'stop'
];

const zoningKeywords = [
  'zoning', 'ordinance', 'permitting', 'planning board', 'land use', 
  'commission', 'setback', 'regulation', 'zoning change', 'zoning update'
];

const incentiveKeywords = [
  'incentive', 'tax credit', 'grant', 'rebate', 'subsidy', 
  'financial assistance', 'tax break', 'incentive program', 'funding'
];

interface PolicyFlag {
  type: 'moratorium' | 'zoning' | 'incentives';
  detail: string;
  status: string;
}

// Extract text from content field (can be JSON string or object)
const extractContentText = (content: string | Record<string, string> | null | undefined): string => {
  if (!content) return '';
  
  try {
    // If it's a string, try to parse as JSON
    if (typeof content === 'string') {
      const parsed = JSON.parse(content);
      if (typeof parsed === 'object' && parsed !== null) {
        // If it's an object, extract all values
        return Object.values(parsed).join(' ');
      }
      return content;
    }
    
    // If it's already an object, extract all values
    if (typeof content === 'object') {
      return Object.values(content).join(' ');
    }
  } catch (e) {
    // If parsing fails, treat as plain string
    if (typeof content === 'string') {
      return content;
    }
  }
  
  return '';
};

// Extract sentence around a keyword match
const extractSentenceAroundKeyword = (text: string, keyword: string, contextLength: number = 200): string => {
  const lowerText = text.toLowerCase();
  const lowerKeyword = keyword.toLowerCase();
  const index = lowerText.indexOf(lowerKeyword);
  
  if (index === -1) return '';
  
  // Find sentence boundaries
  const start = Math.max(0, index - contextLength);
  const end = Math.min(text.length, index + keyword.length + contextLength);
  
  let sentenceStart = start;
  let sentenceEnd = end;
  
  // Try to find sentence start (look for period, exclamation, question mark)
  for (let i = index; i >= start; i--) {
    if (text[i] === '.' || text[i] === '!' || text[i] === '?') {
      sentenceStart = i + 1;
      break;
    }
  }
  
  // Try to find sentence end
  for (let i = index + keyword.length; i < end; i++) {
    if (text[i] === '.' || text[i] === '!' || text[i] === '?') {
      sentenceEnd = i + 1;
      break;
    }
  }
  
  let extracted = text.substring(sentenceStart, sentenceEnd).trim();
  
  // If extracted text is too short, expand it
  if (extracted.length < 50) {
    extracted = text.substring(Math.max(0, index - 150), Math.min(text.length, index + keyword.length + 150)).trim();
  }
  
  // Clean up: remove leading/trailing punctuation, capitalize first letter
  extracted = extracted.replace(/^[^\w]+/, '').trim();
  if (extracted.length > 0) {
    extracted = extracted.charAt(0).toUpperCase() + extracted.slice(1);
  }
  
  return extracted || '';
};

// Determine smart status based on detail text
const determineStatus = (type: 'moratorium' | 'zoning' | 'incentives', detail: string): string => {
  const lowerDetail = detail.toLowerCase();
  
  if (type === 'moratorium') {
    // FIRST: Check for explicit statements that there is NO moratorium (highest priority)
    if (lowerDetail.includes('no moratorium') || lowerDetail.includes('no moratoriums') ||
        lowerDetail.includes('not been reported') || lowerDetail.includes('no organized opposition') ||
        lowerDetail.includes('no ban') || lowerDetail.includes('no prohibition') ||
        lowerDetail.includes('not in place') || lowerDetail.includes('permitting open') ||
        lowerDetail.includes('no restriction') || lowerDetail.includes('allows') ||
        lowerDetail.includes('no current moratorium') || lowerDetail.includes('no active moratorium')) {
      return 'Not Active';
    }
    // Check for lifted/expired moratoriums
    if (lowerDetail.includes('lifted') || lowerDetail.includes('expired') || 
        lowerDetail.includes('ended') || lowerDetail.includes('removed') ||
        lowerDetail.includes('no longer') || lowerDetail.includes('rescinded')) {
      return 'Lifted / Expired';
    }
    // Check for under review/pending moratoriums (but not future/potential ones)
    if ((lowerDetail.includes('under review') || lowerDetail.includes('pending') || 
         lowerDetail.includes('proposed') || lowerDetail.includes('consideration') ||
         lowerDetail.includes('being discussed') || lowerDetail.includes('draft')) &&
        !lowerDetail.includes('potential') && !lowerDetail.includes('future') &&
        !lowerDetail.includes('may') && !lowerDetail.includes('could')) {
      return 'Under Review / Pending';
    }
    // Check for active ban (only if explicitly stated, not just mentioning the word)
    if ((lowerDetail.includes('moratorium') || lowerDetail.includes('ban') || 
         lowerDetail.includes('prohibition') || lowerDetail.includes('restriction') ||
         lowerDetail.includes('prohibited') || lowerDetail.includes('halt') ||
         lowerDetail.includes('suspension') || lowerDetail.includes('freeze')) &&
        !lowerDetail.includes('no ') && !lowerDetail.includes('not ') &&
        !lowerDetail.includes('potential') && !lowerDetail.includes('future risk')) {
      return 'Active Ban';
    }
    // If we found moratorium keywords but context suggests no active moratorium, return Not Active
    return 'Not Active';
  }
  
  if (type === 'zoning') {
    // FIRST: Check for stable/maintaining stability (highest priority)
    if (lowerDetail.includes('maintaining regulatory stability') || 
        lowerDetail.includes('maintaining stability') ||
        lowerDetail.includes('regulatory stability') ||
        lowerDetail.includes('stable') || lowerDetail.includes('unchanged') ||
        lowerDetail.includes('no current') || lowerDetail.includes('no updates') ||
        lowerDetail.includes('no changes') || lowerDetail.includes('no action') ||
        lowerDetail.includes('facilitating') && lowerDetail.includes('permitting')) {
      return 'Stable / No Current Action';
    }
    // Check for pending implementation
    if (lowerDetail.includes('pending implementation') || lowerDetail.includes('awaiting enforcement') ||
        lowerDetail.includes('awaiting publication') || lowerDetail.includes('approved but not') ||
        lowerDetail.includes('not yet enforced') || lowerDetail.includes('not yet active')) {
      return 'Pending Implementation';
    }
    // Check for adopted/updated (recently completed)
    if (lowerDetail.includes('adopted') || lowerDetail.includes('updated') || 
        lowerDetail.includes('revised') || lowerDetail.includes('finalized') ||
        lowerDetail.includes('amended') || lowerDetail.includes('enacted') ||
        lowerDetail.includes('implemented') || lowerDetail.includes('established')) {
      return 'Adopted / Updated';
    }
    // Check for under review (only if explicitly about local zoning, not state/federal)
    if ((lowerDetail.includes('under review') || lowerDetail.includes('updating') || 
         lowerDetail.includes('revising') || lowerDetail.includes('being discussed') ||
         lowerDetail.includes('drafting') || lowerDetail.includes('considering') ||
         lowerDetail.includes('proposed') || lowerDetail.includes('in progress')) &&
        !lowerDetail.includes('state and federal') && !lowerDetail.includes('federal levels') &&
        !lowerDetail.includes('potential future') && !lowerDetail.includes('future policy')) {
      return 'Under Review';
    }
    // Default to stable if no clear indication of active changes
    return 'Stable / No Current Action';
  }
  
  if (type === 'incentives') {
    // FIRST: Check for not applicable
    if (lowerDetail.includes('not applicable') || lowerDetail.includes('no incentives') ||
        lowerDetail.includes('no known') || lowerDetail.includes('no state-level') ||
        lowerDetail.includes('none available') || lowerDetail.includes('no programs')) {
      return 'Not Applicable';
    }
    // Check for expired/ended (already happened)
    if (lowerDetail.includes('expired') || lowerDetail.includes('ended') || 
        lowerDetail.includes('discontinued') || lowerDetail.includes('defunded') ||
        lowerDetail.includes('no longer available') || lowerDetail.includes('terminated') ||
        lowerDetail.includes('has ended') || lowerDetail.includes('was discontinued')) {
      return 'Expired / Ended';
    }
    // Check for expiring soon (active but ending) - prioritize this over just "active"
    if ((lowerDetail.includes('expiring') || lowerDetail.includes('expires') ||
         lowerDetail.includes('loss of this incentive') || lowerDetail.includes('ending') ||
         lowerDetail.includes('will end') || lowerDetail.includes('may end') ||
         lowerDetail.includes('beginning in') || lowerDetail.includes('starting in')) &&
        (lowerDetail.includes('202') || lowerDetail.includes('2025') || lowerDetail.includes('2026') ||
         lowerDetail.includes('soon') || lowerDetail.includes('upcoming'))) {
      // Still active but expiring - show as Active but could consider a new status
      // For now, keep as Active since it's technically still active
      return 'Active';
    }
    // Check for announced/upcoming (not yet active)
    if (lowerDetail.includes('announced') || lowerDetail.includes('upcoming') ||
        lowerDetail.includes('approved but') || lowerDetail.includes('introduced but') ||
        lowerDetail.includes('not yet active') || lowerDetail.includes('coming soon') ||
        (lowerDetail.includes('will be') && !lowerDetail.includes('will be available')) ||
        lowerDetail.includes('planned')) {
      return 'Announced / Upcoming';
    }
    // Check for active (available and operational)
    if (lowerDetail.includes('available') || lowerDetail.includes('active') ||
        lowerDetail.includes('offers') || lowerDetail.includes('provides') ||
        lowerDetail.includes('includes') || lowerDetail.includes('tax credit') ||
        lowerDetail.includes('grant') || lowerDetail.includes('rebate') ||
        lowerDetail.includes('program') || lowerDetail.includes('incentive')) {
      return 'Active';
    }
    return 'Active'; // Default for incentives
  }
  
  return 'Active';
};

// Detect policy flags from text
const detectPolicyFlags = (
  summaryText: string | null,
  contentText: string
): PolicyFlag[] => {
  const flags: PolicyFlag[] = [];
  const allText = `${summaryText || ''} ${contentText}`.trim();
  
  if (!allText) return flags;
  
  // Check for moratorium keywords
  for (const keyword of moratoriumKeywords) {
    if (allText.toLowerCase().includes(keyword.toLowerCase())) {
      const detail = extractSentenceAroundKeyword(allText, keyword);
      if (detail) {
        flags.push({
          type: 'moratorium',
          detail,
          status: determineStatus('moratorium', detail)
        });
        break; // Only add one moratorium flag
      }
    }
  }
  
  // Check for zoning keywords
  for (const keyword of zoningKeywords) {
    if (allText.toLowerCase().includes(keyword.toLowerCase())) {
      const detail = extractSentenceAroundKeyword(allText, keyword);
      if (detail) {
        flags.push({
          type: 'zoning',
          detail,
          status: determineStatus('zoning', detail)
        });
        break; // Only add one zoning flag
      }
    }
  }
  
  // Check for incentive keywords
  for (const keyword of incentiveKeywords) {
    if (allText.toLowerCase().includes(keyword.toLowerCase())) {
      const detail = extractSentenceAroundKeyword(allText, keyword);
      if (detail) {
        flags.push({
          type: 'incentives',
          detail,
          status: determineStatus('incentives', detail)
        });
        break; // Only add one incentive flag
      }
    }
  }
  
  return flags;
};

export const SentimentAnalysisLargePopup: React.FC<SentimentAnalysisLargePopupProps> = ({
  isOpen,
  onClose,
  feature,
}) => {
  const [activeTab, setActiveTab] = useState<'summary' | 'policyFlags' | 'references'>('summary');

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      const originalStyle = window.getComputedStyle(document.body).overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalStyle;
      };
    }
  }, [isOpen]);

  // Disable map interactions when modal is open by adding a class to body
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('modal-open');
      // Disable pointer events on map container if it exists
      const mapContainer = document.querySelector('.mapboxgl-map');
      if (mapContainer) {
        (mapContainer as HTMLElement).style.pointerEvents = 'none';
      }
      
      return () => {
        document.body.classList.remove('modal-open');
        const mapContainer = document.querySelector('.mapboxgl-map');
        if (mapContainer) {
          (mapContainer as HTMLElement).style.pointerEvents = 'auto';
        }
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const { properties } = feature;
  const countyName = formatCountyName(properties.county_name);
  const stateName = formatStateName(properties.state_name);
  const sentiment = properties.sentiment || 'Neutral';
  const sentimentConfig = getSentimentConfig(sentiment);
  
  // Check if sentiment is "Limited" - show simple message
  const isLimitedData = sentiment && sentiment.toLowerCase().startsWith('limit');

  // Get summary text (prefer 3 months, then 6 months, then 3 years)
  let summaryText: string | null = null;
  if (isValidSummary(properties.summ_3m)) {
    summaryText = properties.summ_3m || null;
  } else if (isValidSummary(properties.summ_6m)) {
    summaryText = properties.summ_6m || null;
  } else if (isValidSummary(properties.summ_3y)) {
    summaryText = properties.summ_3y || null;
  }
  
  const cleanedSummary = summaryText ? cleanSummaryText(summaryText) : '';

  // Extract content text and detect policy flags
  const contentText = extractContentText(properties.content);
  const policyFlags = useMemo(() => {
    return detectPolicyFlags(summaryText, contentText);
  }, [summaryText, contentText]);

  // Normalize URL for matching (remove trailing slash, convert to lowercase, etc.)
  const normalizeUrl = (url: string): string => {
    if (!url) return '';
    try {
      // Remove trailing slash, convert to lowercase, remove protocol
      let normalized = url.trim().toLowerCase();
      // Remove protocol
      normalized = normalized.replace(/^https?:\/\//, '');
      // Remove trailing slash
      normalized = normalized.replace(/\/$/, '');
      // Remove www.
      normalized = normalized.replace(/^www\./, '');
      // Normalize spaces and underscores in filenames
      normalized = normalized.replace(/\s+/g, '_');
      // Normalize multiple underscores
      normalized = normalized.replace(/_+/g, '_');
      return normalized;
    } catch (e) {
      return url.toLowerCase().trim().replace(/\s+/g, '_');
    }
  };

  // Parse content field to get URL-description mapping
  const parseContentField = (content: string | Record<string, string> | null | undefined): Record<string, string> => {
    const contentMap: Record<string, string> = {};
    
    console.log('Parsing content field. Type:', typeof content, 'Value:', content ? (typeof content === 'string' ? content.substring(0, 200) : 'object') : 'null/undefined');
    
    if (!content) {
      console.log('Content field is empty or null');
      return contentMap;
    }
    
    try {
      let parsed: any = content;
      if (typeof content === 'string') {
        try {
          parsed = JSON.parse(content);
        } catch (parseError) {
          console.error('Failed to parse content as JSON:', parseError);
          // Maybe it's already an object stringified? Try to handle it
          return contentMap;
        }
      }
      
      console.log('Parsed content type:', typeof parsed, 'Is object:', typeof parsed === 'object', 'Is null:', parsed === null);
      
      if (typeof parsed === 'object' && parsed !== null) {
        // Content is a JSON object with URL keys and description values
        const entries = Object.entries(parsed);
        console.log('Content has', entries.length, 'entries');
        
        entries.forEach(([url, description]) => {
          if (typeof url === 'string' && typeof description === 'string') {
            // Store both original and normalized URL for matching
            const normalized = normalizeUrl(url);
            contentMap[normalized] = description;
            contentMap[url] = description; // Also store original for exact match
            // Also store with different space/underscore variations
            const urlWithSpaces = url.replace(/_/g, ' ');
            const urlWithUnderscores = url.replace(/\s+/g, '_');
            if (urlWithSpaces !== url) contentMap[normalizeUrl(urlWithSpaces)] = description;
            if (urlWithUnderscores !== url) contentMap[normalizeUrl(urlWithUnderscores)] = description;
          }
        });
        
        console.log('Content map created with', Object.keys(contentMap).length, 'URL variations');
      } else {
        console.log('Content is not an object or is null');
      }
    } catch (e) {
      console.error('Error parsing content field:', e);
    }
    
    return contentMap;
  };

  // Extract title from description text
  const extractTitleFromDescription = (description: string): string | null => {
    if (!description) return null;
    
    // Strategy 1: Look for the most complete title pattern first
    // Pattern: "2025 Delaware Solar Incentives, Tax Credits, Rebates, & Exemptions"
    // This matches: Year + State + "Solar Incentives" + comma-separated list
    const fullTitlePattern = /\b(20\d{2})\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+(Solar\s+Incentives[^.]{0,200}?)(?:\s+(?:Average|Find out|Last updated|Written by|Edited by|Overview|Why you))/i;
    const fullMatch = description.match(fullTitlePattern);
    if (fullMatch) {
      const year = fullMatch[1];
      const state = fullMatch[2];
      let titlePart = fullMatch[3].trim();
      // Clean up title part
      titlePart = titlePart.replace(/[.,;:]+$/, '').trim();
      const title = `${year} ${state} ${titlePart}`;
      if (title.length > 15 && title.length < 200) {
        return title;
      }
    }
    
    // Strategy 2: Look for titles that start with capitalized words (like "Public Hearings Set for...")
    // This catches titles like "Public Hearings Set for Two Solar Facilities Proposed to be Sited in Caroline County"
    const sentenceCaseTitlePattern = /^([A-Z][^.!?]{20,150}?)(?:\s+(?:For Immediate Release|Last updated|Written by|Edited by|Average|Find out|Overview|Why you|Media Contact|CONTACT|COMMISSIONERS))/i;
    const sentenceMatch = description.match(sentenceCaseTitlePattern);
    if (sentenceMatch && sentenceMatch[1]) {
      let title = sentenceMatch[1].trim();
      // Clean up common prefixes
      title = title
        .replace(/^(Guide to|Home Solar Incentives)\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (title.length > 15 && title.length < 200) {
        return title;
      }
    }
    
    // Strategy 3: Look for year + state + topic pattern (more flexible)
    const yearStateTopicPattern = /\b(20\d{2})\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+((?:Solar|Energy|Incentives|Tax|Credits|Rebates|Programs|Policy|Regulations|Facilities|Hearings)[^.]{0,150}?)(?:\s+(?:Average|Find out|Last updated|Written by|Edited by|Overview|Why you|For Immediate|Media Contact))/i;
    const yearStateMatch = description.match(yearStateTopicPattern);
    if (yearStateMatch) {
      const year = yearStateMatch[1];
      const state = yearStateMatch[2];
      let topic = yearStateMatch[3].trim();
      topic = topic.replace(/[.,;:]+$/, '').trim();
      const title = `${year} ${state} ${topic}`;
      if (title.length > 15 && title.length < 200) {
        return title;
      }
    }
    
    // Strategy 4: Look for repeated title-like phrases (appears multiple times in text)
    // Pattern: "Delaware Solar Incentives, Tax Credits, Rebates, & Exemptions"
    const repeatedTitlePattern = /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+(Solar\s+Incentives[^.]{0,150}?)(?:\s*,\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)*(?:\s+&\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)?/;
    const repeatedMatch = description.match(repeatedTitlePattern);
    if (repeatedMatch) {
      let title = repeatedMatch[0].trim();
      // Clean up
      title = title
        .replace(/^Guide to\s+/i, '')
        .replace(/^Home\s+Solar\s+Incentives\s+[A-Z][a-z]+\s+\d{4}\s+/i, '')
        .replace(/\s+(?:Average|Find out|Last updated|Written by|Edited by|Overview|Why you).*$/i, '')
        .trim();
      if (title.length > 15 && title.length < 200) {
        return title;
      }
    }
    
    // Strategy 5: Extract text before common stop words
    const beforeStopWordsPattern = /^(.{20,200}?)(?:\s+(?:Average|Find out|Last updated|Written by|Edited by|Overview|Why you|For Immediate|Media Contact|CONTACT|COMMISSIONERS|Home Solar))/i;
    const beforeMatch = description.match(beforeStopWordsPattern);
    if (beforeMatch && beforeMatch[1]) {
      let title = beforeMatch[1].trim();
      // Clean up
      title = title
        .replace(/^Guide to\s+/i, '')
        .replace(/^Home\s+Solar\s+Incentives\s+[A-Z][a-z]+\s+\d{4}\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (title.length > 15 && title.length < 200) {
        return title;
      }
    }
    
    // Strategy 6: Look for the longest capitalized phrase that looks like a title
    const capitalizedPhrases = description.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){2,}(?:\s*,\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)*(?:\s+&\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)?)/);
    if (capitalizedPhrases && capitalizedPhrases[0]) {
      const title = capitalizedPhrases[0].trim();
      if (title.length > 15 && title.length < 200) {
        return title;
      }
    }
    
    return null;
  };

  // Extract date from description text (accepts month + year only as requested)
  const extractDateFromText = (text: string): string | null => {
    if (!text) return null;
    
    // Look for "Last updated:" pattern first (most reliable)
    const lastUpdatedMatch = text.match(/last\s+updated[:\s]+([^,.\n]+)/i);
    if (lastUpdatedMatch && lastUpdatedMatch[1]) {
      const dateStr = lastUpdatedMatch[1].trim();
      // Try to parse it
      const monthYearMatch = dateStr.match(/(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s*(\d{4})/i);
      if (monthYearMatch) {
        const month = monthYearMatch[1];
        const year = monthYearMatch[2];
        // Format as "Month Year" (e.g., "November 2025")
        return `${month.charAt(0).toUpperCase() + month.slice(1).toLowerCase()} ${year}`;
      }
      // If it's just a year, return it
      const yearOnly = dateStr.match(/\b(20\d{2})\b/);
      if (yearOnly) {
        return yearOnly[1];
      }
    }
    
    // Common date patterns (including month + year only)
    const datePatterns = [
      // Full date: Month DD, YYYY
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(\d{4})\b/i,
      // Abbreviated: Mon DD, YYYY
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s+(\d{1,2}),\s+(\d{4})\b/i,
      // Month + Year only (no space): November2025
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)(\d{4})\b/i,
      // Month + Year only (with space): November 2025
      /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i,
      // Abbreviated month + year: Nov 2025 or Nov2025
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s*(\d{4})\b/i,
      // ISO format: YYYY-MM-DD
      /\b(\d{4}-\d{2}-\d{2})\b/,
      // US format: MM/DD/YYYY
      /\b(\d{1,2}\/\d{1,2}\/\d{4})\b/,
      // Year only: 2025
      /\b(20\d{2})\b/,
    ];
    
    for (const pattern of datePatterns) {
      const match = text.match(pattern);
      if (match) {
        // For month + year patterns, format nicely
        if (match[1] && match[2] && !match[3]) {
          // Month + Year only (e.g., "November2025" or "November 2025")
          const month = match[1];
          const year = match[2];
          // Capitalize month properly
          const monthFormatted = month.charAt(0).toUpperCase() + month.slice(1).toLowerCase();
          return `${monthFormatted} ${year}`;
        } else if (match[1] && match[2] && match[3]) {
          // Full date (e.g., "November 15, 2025")
          const month = match[1];
          const day = match[2];
          const year = match[3];
          const monthFormatted = month.charAt(0).toUpperCase() + month.slice(1).toLowerCase();
          return `${monthFormatted} ${day}, ${year}`;
        } else {
          // Return the matched date as-is
          return match[0];
        }
      }
    }
    
    return null;
  };

  // Helper function to parse articles from a property
  const parseArticles = (urlProperty: string | any[] | undefined): any[] => {
    if (!urlProperty) {
      console.log('parseArticles: urlProperty is empty/null/undefined');
      return [];
    }
    
    // Handle empty string
    if (typeof urlProperty === 'string' && urlProperty.trim() === '') {
      console.log('parseArticles: urlProperty is empty string');
      return [];
    }
    
    // Handle string that looks like empty array
    if (typeof urlProperty === 'string' && (urlProperty.trim() === '[]' || urlProperty.trim() === '[ ]')) {
      console.log('parseArticles: urlProperty is empty array string');
      return [];
    }
    
    console.log('parseArticles: Input type:', typeof urlProperty, 'Value preview:', 
      typeof urlProperty === 'string' ? urlProperty.substring(0, 200) : Array.isArray(urlProperty) ? `Array[${urlProperty.length}]` : urlProperty);
    
    try {
      let parsed: any;
      if (typeof urlProperty === 'string') {
        // First, try standard JSON parsing
        try {
          parsed = JSON.parse(urlProperty);
          console.log('Successfully parsed as standard JSON');
        } catch (jsonError) {
          // If that fails, it might be Python-style JSON with single quotes
          // Use Function constructor to safely evaluate Python-style JSON
          console.log('Standard JSON parse failed, trying Function constructor for Python-style JSON...');
          try {
            // Function constructor is safer than eval and can handle Python-style dict/list syntax
            parsed = new Function('return ' + urlProperty)();
            console.log('Successfully parsed using Function constructor');
          } catch (functionError) {
            console.error('Function constructor also failed:', functionError);
            // Last resort: try to convert single quotes to double quotes
            try {
              // Simple conversion: replace 'key': 'value' with "key": "value"
              // This is a basic approach that should work for most cases
              let converted = urlProperty
                .replace(/'/g, '"'); // Replace all single quotes with double quotes
              
              console.log('Trying converted string (single to double quotes)...');
              parsed = JSON.parse(converted);
              console.log('Successfully parsed after converting quotes');
            } catch (convertedError) {
              console.error('All parsing methods failed:', convertedError);
              throw jsonError; // Throw original error
            }
          }
        }
      } else {
        parsed = urlProperty;
      }
      
      console.log('parseArticles: Parsed type:', typeof parsed, 'Is array:', Array.isArray(parsed));
      
      if (Array.isArray(parsed)) {
        console.log('parseArticles: Array length:', parsed.length);
        // Include all valid objects, even if they have "Unnamed Article" or "No Date"
        // This ensures we show references even when metadata is incomplete
        const filtered = parsed.filter((item: any) => {
          // Keep the item if it's a valid object (non-null, non-array)
          if (!item || typeof item !== 'object' || Array.isArray(item)) {
            console.log('parseArticles: Filtered out item:', item);
            return false;
          }
          // Include all valid objects - we'll handle missing fields in the display logic
          return true;
        });
        console.log('parseArticles: Filtered array length:', filtered.length, 'Items:', filtered);
        return filtered;
      } else {
        console.log('parseArticles: Parsed value is not an array:', parsed, 'Type:', typeof parsed);
        // If it's still a string that looks like an array, try one more time
        if (typeof parsed === 'string' && parsed.trim().startsWith('[')) {
          console.log('Parsed value is still a string starting with [, trying Function constructor...');
          try {
            const evalParsed = new Function('return ' + parsed)();
            if (Array.isArray(evalParsed)) {
              console.log('Successfully parsed using Function constructor on parsed string');
              return evalParsed.filter((item: any) => item && typeof item === 'object' && !Array.isArray(item));
            }
          } catch (e) {
            console.error('Function constructor on parsed string also failed:', e);
          }
        }
      }
    } catch (e) {
      console.error('Error parsing articles:', e, 'Input was:', urlProperty);
    }
    return [];
  };

  // Parse articles/references - prefer url_6m, fallback to url_3m, then url_3y
  // Use useMemo to ensure stable computation
  // Track which source each article came from
  const articles = useMemo(() => {
    console.log('=== Parsing Articles (useMemo) ===');
    console.log('url_6m type:', typeof properties.url_6m, 'value:', properties.url_6m);
    console.log('url_3m type:', typeof properties.url_3m, 'value:', properties.url_3m);
    console.log('url_3y type:', typeof properties.url_3y, 'value:', properties.url_3y);
    
    const allArticles: Array<{ article: any; source: 'url_3m' | 'url_6m' | 'url_3y' }> = [];
    
    // Try url_6m first
    const articles6m = parseArticles(properties.url_6m);
    console.log('Articles from url_6m:', articles6m.length);
    articles6m.forEach(article => {
      allArticles.push({ article, source: 'url_6m' });
    });
    
    // Then url_3m
    const articles3m = parseArticles(properties.url_3m);
    console.log('Articles from url_3m:', articles3m.length);
    articles3m.forEach(article => {
      allArticles.push({ article, source: 'url_3m' });
    });
    
    // Finally url_3y
    const articles3y = parseArticles(properties.url_3y);
    console.log('Articles from url_3y:', articles3y.length);
    articles3y.forEach(article => {
      allArticles.push({ article, source: 'url_3y' });
    });
    
    console.log('Final articles count:', allArticles.length);
    return allArticles;
  }, [properties.url_6m, properties.url_3m, properties.url_3y]);

  // Enhance articles with data from content field
  const contentMap = useMemo(() => parseContentField(properties.content), [properties.content]);
  
  // Enhance articles with content field data
  const enhancedArticles = useMemo(() => {
    console.log('=== Article Enhancement Debug ===');
    console.log('Total articles to process:', articles.length);
    console.log('Content map size:', Object.keys(contentMap).length);
    if (Object.keys(contentMap).length > 0) {
      console.log('Sample content URLs:', Object.keys(contentMap).slice(0, 3));
    }
    
    const enhanced = articles.map(({ article, source }, index) => {
    const articleUrl = article.url || article.link || article.reference || '';
    const enhancedArticle = { ...article, _source: source };
    
    console.log(`\n--- Processing Article ${index + 1} ---`);
    console.log('Article URL:', articleUrl);
    console.log('Article data:', { 
      article_name: article.article_name, 
      title: article.title, 
      name: article.name,
      date: article.date,
      published_date: article.published_date 
    });
    
    // If article has URL, try to match it with content (try both exact and normalized)
    if (articleUrl) {
      const normalizedArticleUrl = normalizeUrl(articleUrl);
      console.log('Normalized article URL:', normalizedArticleUrl);
      
      let description = contentMap[articleUrl] || contentMap[normalizedArticleUrl];
      
      // If still no match, try to find by partial URL match
      if (!description) {
        console.log('No direct match found, trying partial matching...');
        for (const [contentUrl, contentDesc] of Object.entries(contentMap)) {
          const normalizedContentUrl = normalizeUrl(contentUrl);
          // Check if URLs match (normalized)
          if (normalizedContentUrl === normalizedArticleUrl) {
            description = contentDesc as string;
            console.log('Found match via normalized URL:', contentUrl);
            break;
          }
          // Also try domain + path matching
          const articleDomain = normalizedArticleUrl.split('/')[0];
          const contentDomain = normalizedContentUrl.split('/')[0];
          if (articleDomain === contentDomain) {
            const articlePath = normalizedArticleUrl.split('/').slice(1).join('/');
            const contentPath = normalizedContentUrl.split('/').slice(1).join('/');
            if (articlePath && contentPath && 
                (articlePath.includes(contentPath) || contentPath.includes(articlePath))) {
              description = contentDesc as string;
              console.log('Found match via path matching:', contentUrl);
              break;
            }
          }
        }
      } else {
        console.log('Found direct match in content map');
      }
      
      if (description) {
        console.log('Found matching description for URL:', articleUrl);
        console.log('Description preview:', description.substring(0, 300));
        
        // If article is missing title, try to extract from content description
        if (!enhancedArticle.article_name && !enhancedArticle.title && !enhancedArticle.name) {
          const extractedTitle = extractTitleFromDescription(description);
          if (extractedTitle) {
            enhancedArticle.article_name = extractedTitle;
            console.log('✅ Extracted title:', extractedTitle);
          } else {
            console.log('❌ Failed to extract title. Description start:', description.substring(0, 300));
          }
        } else {
          console.log('Article already has title:', enhancedArticle.article_name || enhancedArticle.title || enhancedArticle.name);
        }
        
        // If article is missing date, try to extract from content description
        if (!enhancedArticle.date && !enhancedArticle.published_date && !enhancedArticle.timestamp) {
          const extractedDate = extractDateFromText(description);
          if (extractedDate) {
            enhancedArticle.date = extractedDate;
            console.log('✅ Extracted date:', extractedDate);
          } else {
            console.log('❌ Failed to extract date. Description start:', description.substring(0, 300));
          }
        } else {
          console.log('Article already has date:', enhancedArticle.date || enhancedArticle.published_date || enhancedArticle.timestamp);
        }
      } else {
        console.log('❌ No matching content found for URL:', articleUrl);
        console.log('Available content URLs (first 10):', Object.keys(contentMap).slice(0, 10));
        console.log('Normalized article URL:', normalizeUrl(articleUrl));
      }
    }
    
    return enhancedArticle;
    });

    const toTimestamp = (a: any): number => {
      const rawDate = a?.date || a?.published_date || a?.timestamp;
      if (!rawDate) return Number.NEGATIVE_INFINITY;
      const parsed = Date.parse(String(rawDate).trim());
      return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
    };

    // Newest first; undated/unparseable references go to the end.
    return enhanced.sort((left, right) => toTimestamp(right) - toTimestamp(left));
  }, [articles, contentMap]);

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50"
      onClick={onClose}
      style={{ pointerEvents: 'auto' }}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-[65vw] max-w-5xl h-[75vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        style={{ pointerEvents: 'auto' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-4">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
              {countyName}{stateName ? `, ${stateName}` : ''}
            </h2>
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full border ${sentimentConfig.bgColor} ${sentimentConfig.textColor} ${sentimentConfig.borderColor}`}
            >
              {sentimentConfig.icon}
              <span className="text-sm font-medium">{sentimentConfig.label}</span>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Tabs - Hide tabs for Limited data */}
        {!isLimitedData && (
          <div className="flex border-b border-gray-200 dark:border-gray-700">
            <button
              onClick={() => setActiveTab('summary')}
              className={`px-6 py-3 font-medium transition-colors ${
                activeTab === 'summary'
                  ? 'text-green-600 dark:text-green-400 border-b-2 border-green-600 dark:border-green-400'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }`}
            >
              Summary
            </button>
            <button
              onClick={() => setActiveTab('policyFlags')}
              className={`px-6 py-3 font-medium transition-colors ${
                activeTab === 'policyFlags'
                  ? 'text-green-600 dark:text-green-400 border-b-2 border-green-600 dark:border-green-400'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }`}
            >
              Policy Flags
            </button>
            <button
              onClick={() => setActiveTab('references')}
              className={`px-6 py-3 font-medium transition-colors ${
                activeTab === 'references'
                  ? 'text-green-600 dark:text-green-400 border-b-2 border-green-600 dark:border-green-400'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }`}
            >
              References
            </button>
          </div>
        )}

        {/* Content */}
        <div 
          className="flex-1 overflow-y-auto p-6"
        >
          {isLimitedData ? (
            <div className="flex flex-col items-center justify-center h-full text-center space-y-4">
              <AlertTriangle className="w-16 h-16 text-gray-400" />
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white">
                Limited Data Available
              </h3>
              <p className="text-gray-600 dark:text-gray-400 max-w-md">
                Our data for {countyName}{stateName ? `, ${stateName}` : ''} is currently in an early stage. We're in the process of collecting more sources, which will allow for stronger, more reliable analysis moving forward.
              </p>
            </div>
          ) : activeTab === 'summary' ? (
            <div className="prose dark:prose-invert max-w-none">
              {cleanedSummary ? (
                <p className="text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap">
                  {cleanedSummary}
                </p>
              ) : (
                <p className="text-gray-500 dark:text-gray-400 italic">
                  No summary available for this county.
                </p>
              )}
            </div>
          ) : activeTab === 'policyFlags' ? (
            <div className="space-y-4">
              {policyFlags.length > 0 ? (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
                  <div className="bg-gray-50 dark:bg-gray-700/50 px-4 py-3 border-b border-gray-200 dark:border-gray-700">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                      Policy Flags
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-gray-50 dark:bg-gray-700/30">
                        <tr>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                            Policy Flag
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                            Status
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                            Detail
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                        {policyFlags.map((flag, index) => {
                          let flagLabel = '';
                          let icon = null;
                          let statusColor = '';
                          let iconColor = '';
                          
                          if (flag.type === 'moratorium') {
                            flagLabel = 'Solar Moratorium';
                            // Status-based styling for moratorium
                            if (flag.status === 'Active Ban') {
                              icon = <AlertTriangle className="h-4 w-4" />;
                              iconColor = 'text-red-600 dark:text-red-400';
                              statusColor = 'text-red-700 dark:text-red-400';
                            } else if (flag.status === 'Under Review / Pending') {
                              icon = <AlertTriangle className="h-4 w-4" />;
                              iconColor = 'text-orange-600 dark:text-orange-400';
                              statusColor = 'text-orange-700 dark:text-orange-400';
                            } else if (flag.status === 'Not Active') {
                              icon = <AlertTriangle className="h-4 w-4" />;
                              iconColor = 'text-green-600 dark:text-green-400';
                              statusColor = 'text-green-700 dark:text-green-400';
                            } else if (flag.status === 'Lifted / Expired') {
                              icon = <AlertTriangle className="h-4 w-4" />;
                              iconColor = 'text-blue-600 dark:text-blue-400';
                              statusColor = 'text-blue-700 dark:text-blue-400';
                            } else {
                              icon = <AlertTriangle className="h-4 w-4" />;
                              iconColor = 'text-red-600 dark:text-red-400';
                              statusColor = 'text-red-700 dark:text-red-400';
                            }
                          } else if (flag.type === 'zoning') {
                            flagLabel = 'Zoning Update';
                            // Status-based styling for zoning
                            if (flag.status === 'Under Review') {
                              icon = <Building2 className="h-4 w-4" />;
                              iconColor = 'text-orange-600 dark:text-orange-400';
                              statusColor = 'text-orange-700 dark:text-orange-400';
                            } else if (flag.status === 'Adopted / Updated') {
                              icon = <Building2 className="h-4 w-4" />;
                              iconColor = 'text-green-600 dark:text-green-400';
                              statusColor = 'text-green-700 dark:text-green-400';
                            } else if (flag.status === 'Pending Implementation') {
                              icon = <Building2 className="h-4 w-4" />;
                              iconColor = 'text-yellow-600 dark:text-yellow-400';
                              statusColor = 'text-yellow-700 dark:text-yellow-400';
                            } else if (flag.status === 'Stable / No Current Action') {
                              icon = <Building2 className="h-4 w-4" />;
                              iconColor = 'text-gray-600 dark:text-gray-400';
                              statusColor = 'text-gray-700 dark:text-gray-400';
                            } else {
                              icon = <Building2 className="h-4 w-4" />;
                              iconColor = 'text-orange-600 dark:text-orange-400';
                              statusColor = 'text-orange-700 dark:text-orange-400';
                            }
                          } else if (flag.type === 'incentives') {
                            flagLabel = 'State Incentives';
                            // Status-based styling for incentives
                            if (flag.status === 'Active') {
                              icon = <DollarSign className="h-4 w-4" />;
                              iconColor = 'text-green-600 dark:text-green-400';
                              statusColor = 'text-green-700 dark:text-green-400';
                            } else if (flag.status === 'Announced / Upcoming') {
                              icon = <DollarSign className="h-4 w-4" />;
                              iconColor = 'text-yellow-600 dark:text-yellow-400';
                              statusColor = 'text-yellow-700 dark:text-yellow-400';
                            } else if (flag.status === 'Expired / Ended') {
                              icon = <DollarSign className="h-4 w-4" />;
                              iconColor = 'text-red-600 dark:text-red-400';
                              statusColor = 'text-red-700 dark:text-red-400';
                            } else if (flag.status === 'Not Applicable') {
                              icon = <DollarSign className="h-4 w-4" />;
                              iconColor = 'text-gray-600 dark:text-gray-400';
                              statusColor = 'text-gray-700 dark:text-gray-400';
                            } else {
                              icon = <DollarSign className="h-4 w-4" />;
                              iconColor = 'text-green-600 dark:text-green-400';
                              statusColor = 'text-green-700 dark:text-green-400';
                            }
                          }
                          
                          return (
                            <tr key={index} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                              <td className="px-4 py-3 whitespace-nowrap text-sm font-medium text-gray-900 dark:text-white">
                                {flagLabel}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <span className={iconColor}>
                                    {icon}
                                  </span>
                                  <span className={`text-sm font-medium ${statusColor}`}>
                                    {flag.status}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
                                {flag.detail}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <p className="text-gray-500 dark:text-gray-400 italic">
                  No policy flags detected for this county.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {enhancedArticles.length > 0 ? (
                enhancedArticles.map((article, index) => {
                  // Get URL - handle various field names
                  const url = article.url || article.link || article.reference || '';
                  
                  // Get title - handle various field names
                  // Check for "article name" (with space) as that's what the backend uses
                  let title = article['article name'] || article.article_name || article.title || article.name;
                  
                  // If title is "Unnamed Article" or missing, try to extract from URL
                  if (!title || title.toLowerCase().trim() === 'unnamed article') {
                    if (url) {
                      // First try to extract title from URL
                      const extractedTitle = extractTitleFromUrl(url);
                      if (extractedTitle) {
                        title = extractedTitle;
                      } else {
                        // Fallback to domain name
                        const domain = getDomainFromUrl(url);
                        title = domain || `Article ${index + 1}`;
                      }
                    } else {
                      title = `Article ${index + 1}`;
                    }
                  }
                  
                  // Get date - if "No Date" or empty, show time period based on source
                  let date = article.date || article.published_date || article.timestamp || '';
                  const source = article._source || 'url_6m'; // Default to url_6m if not set
                  
                  // If date is "No Date" or empty, replace with time period based on source
                  if (!date || date.toLowerCase().trim() === 'no date' || date.trim() === '') {
                    if (source === 'url_3m') {
                      date = 'Under 3 months';
                    } else if (source === 'url_6m') {
                      date = 'Under 6 months';
                    } else if (source === 'url_3y') {
                      date = 'Under 3 years';
                    } else {
                      date = 'No Date'; // Fallback
                    }
                  }

                  return (
                    <div
                      key={index}
                      className="p-4 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1">
                          <h3 className="font-medium text-gray-900 dark:text-white mb-2">
                            {title}
                          </h3>
                          {url ? (
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm text-blue-600 dark:text-blue-400 hover:underline break-all"
                            >
                              {url}
                            </a>
                          ) : (
                            <p className="text-sm text-gray-500 dark:text-gray-400 italic">
                              URL not available
                            </p>
                          )}
                          {date ? (
                            <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
                              Published: {date}
                            </p>
                          ) : null}
                        </div>
                        {url && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                          >
                            View
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="text-gray-500 dark:text-gray-400 italic">
                  No references available for this county.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

