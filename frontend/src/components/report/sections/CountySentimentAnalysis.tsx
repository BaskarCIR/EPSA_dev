
import React, { useState, useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { useReportStore } from '../../../stores/reportStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTabContext } from '../contexts/TabContext';
import { ensureSentenceEnding } from '@/utils/textFormatting';
import { 
  TrendingUp, 
  TrendingDown, 
  Minus, 
  MapPin, 
  AlertTriangle, 
  Calendar,
  ExternalLink,
  Clock,
  BarChart3,
  Link
} from 'lucide-react';

// Type definition for county sentiment data
interface CountySentimentData {
  county: string;
  explanation: string;
  sentiment_analysis: string;
  state_code: string;
  cached?: boolean;
  module_used?: string;
}

// Type for multiple counties (API response format)
interface CountySentimentResponse {
  counties: CountySentimentData[];
  all_modules?: Record<string, CountySentimentData[]>;
  selected_module?: string;
  processing_time_ms?: number;
}

// Interface for parsed time period data
interface TimePeriodData {
  period: string;
  summary: string;
  references: Reference[];
  hasData: boolean;
}

interface Reference {
  title: string;
  url: string;
  date: string;
}

// Function to extract sentiment from analysis text
export const extractSentiment = (text: string) => {
  // Match Positive, Negative, Neutral, or anything starting with "Limit" (Limited, Limited Data, etc.)
  const match = text.match(/Overall Sentiment\s*[:\-]?\s*(Positive|Negative|Neutral|Limited(?:\s+Data)?)/i);
  if (match) {
    const sentiment = match[1];
    // Normalize Limited Data variations
    if (sentiment.toLowerCase().startsWith("limit")) {
      return "Limited Data";
    }
    return sentiment.charAt(0).toUpperCase() + sentiment.slice(1).toLowerCase();
  }
  return "Unknown";
};

// Function to parse time-based data from sentiment analysis
const parseTimeBasedData = (text: string): TimePeriodData[] => {
  const periods = ['3 months', '6 months', '3 years'];
  const results: TimePeriodData[] = [];

  // Utility to escape text for use in RegExp construction
  const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Match period headers directly and parse either:
  // 1) explicit "Summary:" blocks, or
  // 2) plain text summaries (legacy/cached backend responses).
  const periodHeaderRegex = new RegExp(
    `^\\s*(?:${periods.map(escapeRegExp).join('|')})\\s*$`,
    'gmi'
  );
  const matches = [...text.matchAll(periodHeaderRegex)];

  // Helper to find the end index for a section
  const findSectionEnd = (startIdx: number): number => {
    // Next REAL header or Overall Sentiment or end of text
    for (let i = 0; i < matches.length; i += 1) {
      const m = matches[i];
      if ((m.index ?? 0) > startIdx) {
        return m.index as number;
      }
    }
    const overallMatch = text.match(/^\s*Overall Sentiment\b[\s\S]*$/im);
    if (overallMatch && (overallMatch.index as number) > startIdx) {
      return overallMatch.index as number;
    }
    return text.length;
  };

  if (matches.length === 0) {
    // Fallback to default empty structure
    return periods.map((p) => ({ period: p, summary: '', references: [], hasData: false }));
  }

  // Process each expected period in order to keep stable UI order
  periods.forEach((period) => {
    // Find header for this period
    const headerRegex = new RegExp(`^\\s*${escapeRegExp(period)}\\s*$`, 'mi');
    const headerMatch = headerRegex.exec(text);

    if (!headerMatch || headerMatch.index === undefined) {
      results.push({ period, summary: '', references: [], hasData: false });
      return;
    }

    const startIdx = headerMatch.index as number;
    const endIdx = findSectionEnd(startIdx + headerMatch[0].length);
    const sectionText = text.slice(startIdx, endIdx);

    // Extract summary:
    // - Prefer content after "Summary:" when present.
    // - Otherwise treat everything before "References:" as the summary.
    let summary = '';
    const summaryMatch = sectionText.match(/Summary:\s*([\s\S]*?)(?=\n\s*References:|$)/i);
    if (summaryMatch) {
      summary = summaryMatch[1].trim();
    } else {
      const withoutHeader = sectionText.replace(headerRegex, '').trim();
      const summaryOnly = withoutHeader.split(/\n\s*References:\s*/i)[0] || '';
      summary = summaryOnly.trim();
    }

    // Extract references - everything after "References:" until section end
    const references: Reference[] = [];
    const referencesMatch = sectionText.match(/References:\s*([\s\S]*)$/i);
    if (referencesMatch) {
      const referencesText = referencesMatch[1].trim();
      // Split by bullet points that start with a hyphen; keep Unicode dashes intact in summary lines
      const referenceLines = referencesText
        .split(/\n\s*-\s*/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      referenceLines.forEach((trimmedLine) => {
        // Extract article name, URL, and date from the line
        const articleMatch = trimmedLine.match(/Article Name:\s*(.*?)(?=\s*URL:|$)/i);
        const urlMatch = trimmedLine.match(/URL:\s*(.*?)(?=\s*Date:|$)/i);
        const dateMatch = trimmedLine.match(/Date:\s*(.*?)(?=\s*$)/i);

        if (articleMatch || urlMatch) {
          references.push({
            title: articleMatch ? articleMatch[1].trim() : 'Unnamed Article',
            url: urlMatch ? urlMatch[1].trim() : '',
            date: dateMatch ? dateMatch[1].trim() : 'No Date',
          });
        }
      });
    }

    results.push({
      period,
      summary,
      references,
      hasData: summary.length > 0 || references.length > 0,
    });
  });

  return results;
};

// Function to extract data quality information
const extractDataQuality = (text: string) => {
  const qualityMatch = text.match(/DATA QUALITY NOTICE[:\s]*(.*?)(?=\n|$)/i);
  const articleMatch = text.match(/(\d+)\s*articles?/i);
  
  return {
    notice: qualityMatch ? qualityMatch[1].trim() : null,
    articleCount: articleMatch ? parseInt(articleMatch[1]) : 0
  };
};

// Function to get sentiment icon
const getSentimentIcon = (sentiment: string) => {
  switch (sentiment.toLowerCase()) {
    case 'positive':
      return <TrendingUp className="h-5 w-5 text-green-600" />;
    case 'negative':
      return <TrendingDown className="h-5 w-5 text-red-600" />;
    case 'neutral':
      return <Minus className="h-5 w-5 text-yellow-600" />;
    case 'limited data':
      return <AlertTriangle className="h-5 w-5 text-orange-500" />;
    default:
      return <Minus className="h-5 w-5 text-gray-600" />;
  }
};

// Function to get sentiment color classes
const getSentimentColors = (sentiment: string) => {
  switch (sentiment.toLowerCase()) {
    case 'positive':
      return {
        bg: 'bg-green-600',
        border: 'border-green-500',
        text: 'text-green-600',
        light: 'bg-green-50',
        dark: 'bg-green-900/20'
      };
    case 'negative':
      return {
        bg: 'bg-red-600',
        border: 'border-red-500',
        text: 'text-red-600',
        light: 'bg-red-50',
        dark: 'bg-red-900/20'
      };
    case 'neutral':
      return {
        bg: 'bg-yellow-500',
        border: 'border-yellow-400',
        text: 'text-yellow-600',
        light: 'bg-yellow-50',
        dark: 'bg-yellow-900/20'
      };
    case 'limited data':
      return {
        bg: 'bg-orange-500',
        border: 'border-orange-400',
        text: 'text-orange-600',
        light: 'bg-orange-50',
        dark: 'bg-orange-900/20'
      };
    default:
      return {
        bg: 'bg-gray-400',
        border: 'border-gray-300',
        text: 'text-gray-600',
        light: 'bg-gray-50',
        dark: 'bg-gray-900/20'
      };
  }
};

// Function to get period icon
const getPeriodIcon = (period: string) => {
  switch (period) {
    case '3 months':
      return <Clock className="h-4 w-4" />;
    case '6 months':
      return <Calendar className="h-4 w-4" />;
    case '3 years':
      return <BarChart3 className="h-4 w-4" />;
    default:
      return <Calendar className="h-4 w-4" />;
  }
};

// Function to convert state code to full state name
const getFullStateName = (stateCode: string): string => {
  const stateCodeToName: Record<string, string> = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas",
    "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware",
    "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
    "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
    "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland",
    "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi",
    "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
    "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
    "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
    "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina",
    "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah",
    "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia",
    "WI": "Wisconsin", "WY": "Wyoming", "DC": "District of Columbia"
  };
  
  const normalizedCode = stateCode?.toUpperCase().trim();
  return stateCodeToName[normalizedCode] || stateCode;
};

// Function to extract title from URL path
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

// Function to get domain name from URL as fallback for unnamed articles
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

const getModuleDisplayCopy = (moduleUsed?: string) => {
  const module = (moduleUsed || 'solar').toLowerCase();
  if (module === 'bess') {
    return {
      ordinances: 'battery storage ordinances',
      projects: 'BESS projects',
    };
  }
  if (module === 'datacenter') {
    return {
      ordinances: 'data center ordinances',
      projects: 'data center projects',
    };
  }
  return {
    ordinances: 'solar ordinances',
    projects: 'solar energy projects',
  };
};

const isPlaceholderSummary = (summary: string): boolean => {
  const text = (summary || '').trim().toLowerCase();
  if (!text) return true;

  // Backend filler copy that should be treated as "no usable summary"
  if (text.includes('usable scraped text was available for')) return true;
  if (text.includes('no usable scraped text was available for')) return true;

  return false;
};

// Function to clean summary text by removing prefixes, leading punctuation, and references section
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
  
  // Trim whitespace only — do not strip trailing periods (they come from the DB)
  cleaned = cleaned.trim();

  // Drop a single stray trailing comma (common OCR/copy artifacts) but keep '.'
  if (/,\s*$/.test(cleaned) && !/\d,\s*$/.test(cleaned)) {
    cleaned = cleaned.replace(/,\s*$/, '').trim();
  }
  
  // Capitalize first letter if the text starts with lowercase
  if (cleaned.length > 0 && /^[a-z]/.test(cleaned)) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  
  return ensureSentenceEnding(cleaned);
};

// Function to get display title for reference (fallback to domain if "Unnamed Article")
const getReferenceTitle = (title: string, url: string): string => {
  if (!title || title.toLowerCase().trim() === 'unnamed article') {
    if (url) {
      // First try to extract title from URL
      const extractedTitle = extractTitleFromUrl(url);
      if (extractedTitle) {
        return extractedTitle;
      }
      // Fallback to domain name
      const domain = getDomainFromUrl(url);
      return domain || 'Unnamed Article';
    }
    return 'Unnamed Article';
  }
  return title;
};

// Component to render a single county's sentiment analysis
const SingleCountySentiment: React.FC<{ countySentiment: CountySentimentData }> = ({ countySentiment }) => {
  const sentiment = extractSentiment(countySentiment.sentiment_analysis);
  const dataQuality = extractDataQuality(countySentiment.sentiment_analysis);
  const colors = getSentimentColors(sentiment);
  const timePeriods = parseTimeBasedData(countySentiment.sentiment_analysis);
  const hasTimeData = timePeriods.some(period => period.hasData);
  const isLimitedData = sentiment.toLowerCase().startsWith("limit");
  const moduleCopy = getModuleDisplayCopy(countySentiment.module_used);

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <Card className="border-l-4" style={{ borderLeftColor: colors.text }}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-muted">
              <MapPin className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="flex-1">
              <CardTitle className="text-lg">County Sentiment Analysis</CardTitle>
              <div className="flex items-center gap-2 mt-1">
                <Badge variant="outline" className="text-sm">
                  {countySentiment.county}, {getFullStateName(countySentiment.state_code)}
                </Badge>
                {getSentimentIcon(sentiment)}
                <span className="text-sm text-muted-foreground">
                  {sentiment} Sentiment
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {dataQuality.articleCount > 0 && (
                <Badge variant="secondary" className="text-xs">
                  {dataQuality.articleCount} article{dataQuality.articleCount !== 1 ? 's' : ''}
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Limited Data Message - Same as layer popup */}
      {isLimitedData && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col items-center justify-center text-center space-y-4 py-8">
              <AlertTriangle className="w-16 h-16 text-gray-400" />
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white">
                Limited Data Available
              </h3>
              <p className="text-gray-600 dark:text-gray-400 max-w-md">
                Our data for {countySentiment.county}{countySentiment.state_code ? `, ${getFullStateName(countySentiment.state_code)}` : ''} is currently in an early stage. We're in the process of collecting more sources, which will allow for stronger, more reliable analysis moving forward.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Disclaimer */}
      <Card>
        <CardContent className="pt-6">
          <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-blue-800 dark:text-blue-200">
                  Data Source Disclaimer
                </p>
                <p className="text-xs text-blue-700 dark:text-blue-300 leading-relaxed text-justify">
                  This county sentiment analysis has been conducted based on available data sources including 
                  county townhall meeting minutes, {moduleCopy.ordinances}, and local news articles. The overall 
                  sentiment reflects the general attitude toward {moduleCopy.projects} and policies within 
                  the specified timeframes.
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Sentiment Legend */}
      <Card>
        <CardContent className="pt-3">
          <div className="space-y-3">
            <h4 className="text-base font-semibold">Sentiment Legend</h4>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2">
              <div className="flex items-center gap-2 text-sm">
                <span className="inline-block h-3 w-3 rounded-full bg-green-600" />
                <span>Positive</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className="inline-block h-3 w-3 rounded-full bg-red-600" />
                <span>Negative</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className="inline-block h-3 w-3 rounded-full bg-yellow-500" />
                <span>Neutral</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className="inline-block h-3 w-3 rounded-full bg-gray-400" />
                <span>Limited Data</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Timeline Analysis - Only show if not limited data */}
      {!isLimitedData && hasTimeData && (
        <Card>
          <CardContent className="pt-6">
            <div className="space-y-6">
              <h3 className="text-lg font-semibold flex items-center gap-2">
                <Calendar className="h-5 w-5" />
                Timeline Analysis
              </h3>
              
              <div className="space-y-4">
                {timePeriods.map((period) => {
                  const hasMeaningfulSummary = !isPlaceholderSummary(period.summary);
                  const showReferences = hasMeaningfulSummary && period.references.length > 0;
                  const showDataCard = hasMeaningfulSummary || showReferences;

                  return (
                    <div key={period.period} className="border-l-4 border-muted pl-4">
                      <div className="flex items-center gap-2 mb-3">
                        {getPeriodIcon(period.period)}
                        <h4 className="font-medium text-base">{period.period}</h4>
                        {!showDataCard && (
                          <Badge variant="outline" className="text-xs">No Data</Badge>
                        )}
                      </div>

                      {showDataCard ? (
                        <div className="space-y-4">
                          {hasMeaningfulSummary && (
                            <div className="space-y-2">
                              <h5 className="text-sm font-medium text-muted-foreground">Summary</h5>
                              <p className="text-sm leading-relaxed text-justify">
                                {cleanSummaryText(period.summary)}
                              </p>
                            </div>
                          )}

                          {showReferences && (
                            <div className="space-y-3">
                              <h5 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                                <Link className="h-4 w-4" />
                                Source References
                              </h5>
                              <div className="space-y-3">
                                {period.references.map((ref, refIndex) => {
                                  const displayTitle = getReferenceTitle(ref.title, ref.url);
                                  return (
                                    <div key={refIndex} className="p-4 rounded-lg bg-muted/30 border hover:bg-muted/50 transition-colors">
                                      <div className="space-y-3">
                                        <div className="flex items-start justify-between gap-3">
                                          <h6 className="text-sm font-medium leading-tight flex-1 text-justify">
                                            {displayTitle}
                                          </h6>
                                          {ref.url && (
                                            <Button
                                              variant="outline"
                                              size="sm"
                                              className="h-8 px-3 shrink-0"
                                              onClick={() => window.open(ref.url, '_blank', 'noopener,noreferrer')}
                                            >
                                              <ExternalLink className="h-3 w-3 mr-1" />
                                              View
                                            </Button>
                                          )}
                                        </div>

                                        {ref.url && (
                                          <div className="text-xs text-muted-foreground">
                                            <span className="font-medium">URL:</span>
                                            <a
                                              href={ref.url}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="text-primary hover:underline break-all ml-1"
                                            >
                                              {ref.url}
                                            </a>
                                          </div>
                                        )}

                                        {ref.date && ref.date !== 'No Date' && (
                                          <div className="text-xs text-muted-foreground">
                                            <span className="font-medium">Published:</span> {ref.date}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground italic text-justify">
                          No news articles specifically related to {moduleCopy.projects}, permitting, or policy changes were found for this time period.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const MultiCountySentimentTabs: React.FC<{ counties: CountySentimentData[]; tabPrefix: string }> = ({ counties, tabPrefix }) => {
  const { setCurrentTab } = useTabContext();
  const [selectedTab, setSelectedTab] = useState(`${tabPrefix}-county-0`);

  const handleTabChange = (value: string) => {
    setSelectedTab(value);
    setCurrentTab(value);
  };

  if (counties.length === 1) {
    return <SingleCountySentiment countySentiment={counties[0]} />;
  }

  return (
    <Tabs
      value={selectedTab}
      onValueChange={handleTabChange}
      className="w-full"
    >
      <TabsList className="flex w-full justify-between gap-0.5 p-1">
        {counties.map((countyData, index) => {
          const tabId = `${tabPrefix}-county-${index}`;
          const sentiment = extractSentiment(countyData.sentiment_analysis);
          const sentimentIcon = getSentimentIcon(sentiment);
          return (
            <TabsTrigger
              key={tabId}
              value={tabId}
              className="flex-1 px-1 py-1 text-sm flex items-center gap-1 justify-center"
            >
              {countyData.county}
              {sentimentIcon}
            </TabsTrigger>
          );
        })}
      </TabsList>

      {counties.map((countyData, index) => {
        const tabId = `${tabPrefix}-county-${index}`;
        return (
          <TabsContent key={tabId} value={tabId} className="mt-4">
            <SingleCountySentiment countySentiment={countyData} />
          </TabsContent>
        );
      })}
    </Tabs>
  );
};

export const CountySentimentAnalysis: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const { setCurrentTab } = useTabContext();
  const [selectedModuleTab, setSelectedModuleTab] = useState('solar');

  // Get county sentiment data from store
  const sectionData = sections['county_sentiment_analysis'];
  const data = sectionData?.data;

  let fallbackCounties: CountySentimentData[] = [];
  let allModules: Record<string, CountySentimentData[]> = {};
  let selectedModule = 'solar';

  if (Array.isArray(data)) {
    fallbackCounties = data;
  } else if (data && typeof data === 'object' && 'counties' in data) {
    const parsed = data as CountySentimentResponse;
    fallbackCounties = parsed.counties || [];
    allModules = parsed.all_modules || {};
    selectedModule = (parsed.selected_module || fallbackCounties[0]?.module_used || 'solar').toLowerCase();
  } else if (data && typeof data === 'object' && 'county' in data) {
    fallbackCounties = [data as CountySentimentData];
  }

  const normalizedModules: Record<string, CountySentimentData[]> = {
    solar: allModules.solar || [],
    bess: allModules.bess || [],
    datacenter: allModules.datacenter || [],
  };

  if (!normalizedModules.solar.length && !normalizedModules.bess.length && !normalizedModules.datacenter.length && fallbackCounties.length) {
    const inferred = (fallbackCounties[0].module_used || selectedModule || 'solar').toLowerCase();
    if (inferred === 'bess') normalizedModules.bess = fallbackCounties;
    else if (inferred === 'datacenter') normalizedModules.datacenter = fallbackCounties;
    else normalizedModules.solar = fallbackCounties;
  }

  const moduleOrder = ['solar', 'bess', 'datacenter'];
  const initialModule = moduleOrder.includes(selectedModule) ? selectedModule : 'solar';

  useEffect(() => {
    setSelectedModuleTab(initialModule);
    setCurrentTab(`county-module-${initialModule}`);
  }, [initialModule, setCurrentTab]);

  if (!data) {
    return <ShimmerEffect />;
  }

  if (!normalizedModules.solar.length && !normalizedModules.bess.length && !normalizedModules.datacenter.length) {
    return <ShimmerEffect />;
  }

  const moduleLabels: Record<string, string> = {
    solar: 'Solar',
    bess: 'BESS',
    datacenter: 'Data Center',
  };

  const handleModuleTabChange = (value: string) => {
    setSelectedModuleTab(value);
    setCurrentTab(value);
  };

  return (
    <div className="space-y-4">
      <Tabs
        value={selectedModuleTab}
        onValueChange={handleModuleTabChange}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-3 gap-1">
          {moduleOrder.map((moduleName) => (
            <TabsTrigger key={moduleName} value={moduleName} className="text-sm">
              {moduleLabels[moduleName]}
            </TabsTrigger>
          ))}
        </TabsList>

        {moduleOrder.map((moduleName) => {
          const moduleCounties = normalizedModules[moduleName] || [];
          return (
            <TabsContent key={moduleName} value={moduleName} className="mt-4">
              {moduleCounties.length > 0 ? (
                <MultiCountySentimentTabs counties={moduleCounties} tabPrefix={`county-module-${moduleName}`} />
              ) : (
                <Card>
                  <CardContent className="pt-6">
                    <p className="text-sm text-muted-foreground italic">
                      No county sentiment data is available for {moduleLabels[moduleName]} for this location.
                    </p>
                  </CardContent>
                </Card>
              )}
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}; 