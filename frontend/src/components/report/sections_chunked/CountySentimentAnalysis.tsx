import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollableTabs } from './ScrollableTabs';
import { ensureSentenceEnding } from '@/utils/textFormatting';
import { useTabContext } from '../contexts/TabContext';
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
  Link,
} from 'lucide-react';

interface CountySentimentData {
  county: string;
  explanation: string;
  sentiment_analysis: string;
  state_code: string;
  cached?: boolean;
  module_used?: string;
}

interface CountySentimentResponse {
  counties: CountySentimentData[];
  all_modules?: Record<string, CountySentimentData[]>;
  selected_module?: string;
  processing_time_ms?: number;
}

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

interface Props {
  data: CountySentimentData[] | CountySentimentResponse | CountySentimentData | null;
  screenshotUrl?: string | null;
  projectType?: string;
  projectComponents?: string[];
}

export const extractSentiment = (text: string) => {
  const match = text.match(/Overall Sentiment\s*[:\-]?\s*(Positive|Negative|Neutral|Limited(?:\s+Data)?)/i);
  if (match) {
    const sentiment = match[1];
    if (sentiment.toLowerCase().startsWith('limit')) {
      return 'Limited Data';
    }
    return sentiment.charAt(0).toUpperCase() + sentiment.slice(1).toLowerCase();
  }
  return 'Unknown';
};

const parseTimeBasedData = (text: string): TimePeriodData[] => {
  const periods = ['3 months', '6 months', '3 years'];
  const results: TimePeriodData[] = [];
  const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const periodHeaderRegex = new RegExp(
    `^\\s*(?:${periods.map(escapeRegExp).join('|')})\\s*$`,
    'gmi',
  );
  const matches = [...text.matchAll(periodHeaderRegex)];

  const findSectionEnd = (startIdx: number): number => {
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
    return periods.map((p) => ({ period: p, summary: '', references: [], hasData: false }));
  }

  periods.forEach((period) => {
    const headerRegex = new RegExp(`^\\s*${escapeRegExp(period)}\\s*$`, 'mi');
    const headerMatch = headerRegex.exec(text);

    if (!headerMatch || headerMatch.index === undefined) {
      results.push({ period, summary: '', references: [], hasData: false });
      return;
    }

    const startIdx = headerMatch.index as number;
    const endIdx = findSectionEnd(startIdx + headerMatch[0].length);
    const sectionText = text.slice(startIdx, endIdx);

    let summary = '';
    const summaryMatch = sectionText.match(/Summary:\s*([\s\S]*?)(?=\n\s*References:|$)/i);
    if (summaryMatch) {
      summary = summaryMatch[1].trim();
    } else {
      const withoutHeader = sectionText.replace(headerRegex, '').trim();
      const summaryOnly = withoutHeader.split(/\n\s*References:\s*/i)[0] || '';
      summary = summaryOnly.trim();
    }

    const references: Reference[] = [];
    const referencesMatch = sectionText.match(/References:\s*([\s\S]*)$/i);
    if (referencesMatch) {
      const referencesText = referencesMatch[1].trim();
      const referenceLines = referencesText
        .split(/\n\s*-\s*/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      referenceLines.forEach((trimmedLine) => {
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

const extractDataQuality = (text: string) => {
  const qualityMatch = text.match(/DATA QUALITY NOTICE[:\s]*(.*?)(?=\n|$)/i);
  const articleMatch = text.match(/(\d+)\s*articles?/i);
  return {
    notice: qualityMatch ? qualityMatch[1].trim() : null,
    articleCount: articleMatch ? parseInt(articleMatch[1]) : 0,
  };
};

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

const getSentimentColors = (sentiment: string) => {
  switch (sentiment.toLowerCase()) {
    case 'positive':
      return { bg: 'bg-green-600', border: 'border-green-500', text: 'text-green-600', light: 'bg-green-50', dark: 'bg-green-900/20' };
    case 'negative':
      return { bg: 'bg-red-600', border: 'border-red-500', text: 'text-red-600', light: 'bg-red-50', dark: 'bg-red-900/20' };
    case 'neutral':
      return { bg: 'bg-yellow-500', border: 'border-yellow-400', text: 'text-yellow-600', light: 'bg-yellow-50', dark: 'bg-yellow-900/20' };
    case 'limited data':
      return { bg: 'bg-orange-500', border: 'border-orange-400', text: 'text-orange-600', light: 'bg-orange-50', dark: 'bg-orange-900/20' };
    default:
      return { bg: 'bg-gray-400', border: 'border-gray-300', text: 'text-gray-600', light: 'bg-gray-50', dark: 'bg-gray-900/20' };
  }
};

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

const getFullStateName = (stateCode: string): string => {
  const stateCodeToName: Record<string, string> = {
    AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas',
    CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
    FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
    IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
    KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
    MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
    MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
    NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
    NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
    OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
    SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
    VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
    WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia',
  };
  const normalizedCode = stateCode?.toUpperCase().trim();
  return stateCodeToName[normalizedCode] || stateCode;
};

const extractTitleFromUrl = (url: string): string | null => {
  if (!url) return null;
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    const skipPatterns = [/\/bill-search\//i, /\/files\/file\//i, /\/file\//i, /\/text\//i, /\/id\//i, /\/search\//i, /\/api\//i, /\/download\//i];
    if (skipPatterns.some((pattern) => pattern.test(pathname))) return null;
    const segments = pathname.split('/').filter((segment) => segment.length > 0);
    if (segments.length === 0) return null;
    let lastSegment = segments[segments.length - 1];
    try { lastSegment = decodeURIComponent(lastSegment); } catch { /* use as-is */ }
    let title = lastSegment.replace(/\.(html|htm|php|aspx|jsp|pdf|doc|docx)$/i, '');
    if (title.length < 15 || /^\d+[a-z]?$/i.test(title) || /^[a-z]\d+$/i.test(title) || /^[a-z]{1,3}\d+[a-z]?$/i.test(title)) return null;
    const alphanumericCount = (title.match(/[a-z0-9]/gi) || []).length;
    if (alphanumericCount < title.length * 0.5) return null;
    if (title.includes('_') && !title.includes('-') && !title.includes(' ')) {
      const hyphenCount = (title.match(/-/g) || []).length;
      if (hyphenCount < 2) return null;
    }
    title = title.replace(/[-_]/g, ' ');
    title = title.replace(/\b(id|text|news|article|page|file|download)\b/gi, '');
    const words = title.split(/\s+/).filter((w) => w.length > 0);
    if (words.length < 3) return null;
    title = words
      .map((word, index) => {
        if (word.length === 0) return '';
        const lowerWords = ['a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by'];
        if (index > 0 && lowerWords.includes(word.toLowerCase())) return word.toLowerCase();
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      })
      .join(' ');
    if (title.length > 80) title = title.substring(0, 77) + '...';
    return title.trim() || null;
  } catch {
    return null;
  }
};

const getDomainFromUrl = (url: string): string => {
  if (!url) return '';
  try {
    const urlObj = new URL(url);
    const domain = urlObj.hostname.replace('www.', '');
    return domain.charAt(0).toUpperCase() + domain.slice(1);
  } catch {
    return '';
  }
};

const getModuleDisplayCopy = (moduleUsed?: string) => {
  const module = (moduleUsed || 'solar').toLowerCase();
  if (module === 'bess') return { ordinances: 'battery storage ordinances', projects: 'BESS projects' };
  if (module === 'datacenter') return { ordinances: 'data center ordinances', projects: 'data center projects' };
  return { ordinances: 'solar ordinances', projects: 'solar energy projects' };
};

const isPlaceholderSummary = (summary: string): boolean => {
  const text = (summary || '').trim().toLowerCase();
  if (!text) return true;
  if (text.includes('usable scraped text was available for')) return true;
  if (text.includes('no usable scraped text was available for')) return true;
  return false;
};

const cleanSummaryText = (text: string): string => {
  if (!text || typeof text !== 'string') return '';
  let cleaned = text;
  cleaned = cleaned.replace(/^Summary:\s*/i, '');
  cleaned = cleaned.replace(/^[a-zA-Z0-9]{1,4}[\s,.)(\-–—]+\s*/i, '');
  cleaned = cleaned.replace(/^[\s,.)(\-–—]+\s*/, '');
  cleaned = cleaned.replace(/^[a-zA-Z]{1,3}[\s,.)(\-–—]+\s*/i, '');
  const referencesIndex = cleaned.search(/\n?\s*References:\s*/i);
  if (referencesIndex !== -1) cleaned = cleaned.substring(0, referencesIndex);
  cleaned = cleaned.trim();
  if (/,\s*$/.test(cleaned) && !/\d,\s*$/.test(cleaned)) cleaned = cleaned.replace(/,\s*$/, '').trim();
  if (cleaned.length > 0 && /^[a-z]/.test(cleaned)) cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return ensureSentenceEnding(cleaned);
};

const getReferenceTitle = (title: string, url: string): string => {
  if (!title || title.toLowerCase().trim() === 'unnamed article') {
    if (url) {
      const extractedTitle = extractTitleFromUrl(url);
      if (extractedTitle) return extractedTitle;
      const domain = getDomainFromUrl(url);
      return domain || 'Unnamed Article';
    }
    return 'Unnamed Article';
  }
  return title;
};

const SingleCountySentiment: React.FC<{ countySentiment: CountySentimentData }> = ({ countySentiment }) => {
  const sentiment = extractSentiment(countySentiment.sentiment_analysis);
  const dataQuality = extractDataQuality(countySentiment.sentiment_analysis);
  const colors = getSentimentColors(sentiment);
  const timePeriods = parseTimeBasedData(countySentiment.sentiment_analysis);
  const hasTimeData = timePeriods.some((period) => period.hasData);
  const isLimitedData = sentiment.toLowerCase().startsWith('limit');
  const moduleCopy = getModuleDisplayCopy(countySentiment.module_used);

  return (
    <div className="space-y-6">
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
                <span className="text-sm text-muted-foreground">{sentiment} Sentiment</span>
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

      {isLimitedData && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col items-center justify-center text-center space-y-4 py-8">
              <AlertTriangle className="w-16 h-16 text-gray-400" />
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white">Limited Data Available</h3>
              <p className="text-gray-600 dark:text-gray-400 max-w-md">
                Our data for {countySentiment.county}
                {countySentiment.state_code ? `, ${getFullStateName(countySentiment.state_code)}` : ''} is currently in
                an early stage. We're in the process of collecting more sources, which will allow for stronger, more
                reliable analysis moving forward.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-6">
          <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-blue-800 dark:text-blue-200">Data Source Disclaimer</p>
                <p className="text-xs text-blue-700 dark:text-blue-300 leading-relaxed text-justify">
                  This county sentiment analysis has been conducted based on available data sources including county
                  townhall meeting minutes, {moduleCopy.ordinances}, and local news articles. The overall sentiment
                  reflects the general attitude toward {moduleCopy.projects} and policies within the specified
                  timeframes.
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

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
                        {!showDataCard && <Badge variant="outline" className="text-xs">No Data</Badge>}
                      </div>
                      {showDataCard ? (
                        <div className="space-y-4">
                          {hasMeaningfulSummary && (
                            <div className="space-y-2">
                              <h5 className="text-sm font-medium text-muted-foreground">Summary</h5>
                              <p className="text-sm leading-relaxed text-justify">{cleanSummaryText(period.summary)}</p>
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
                                          <h6 className="text-sm font-medium leading-tight flex-1 text-justify">{displayTitle}</h6>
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
                                            <a href={ref.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline break-all ml-1">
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
                          No news articles specifically related to {moduleCopy.projects}, permitting, or policy changes
                          were found for this time period.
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

const MultiCountySentimentTabs: React.FC<{ counties: CountySentimentData[]; tabPrefix: string }> = ({
  counties,
  tabPrefix,
}) => {
  const [selectedCountyIdx, setSelectedCountyIdx] = useState(0);

  if (counties.length === 1) {
    return <SingleCountySentiment countySentiment={counties[0]} />;
  }

  const countyTabs = counties.map((countyData, index) => {
    const sentiment = extractSentiment(countyData.sentiment_analysis);
    return {
      id: `${tabPrefix}-${index}`,
      label: countyData.county,
      icon: getSentimentIcon(sentiment),
    };
  });

  return (
    <div className="space-y-4">
      <ScrollableTabs
        variant="segmented"
        tabs={countyTabs}
        activeTab={`${tabPrefix}-${selectedCountyIdx}`}
        onTabChange={(id) => setSelectedCountyIdx(Number(id.replace(`${tabPrefix}-`, '')))}
      />
      <SingleCountySentiment countySentiment={counties[selectedCountyIdx]} />
    </div>
  );
};

export const CountySentimentAnalysis: React.FC<Props> = ({ data, projectType, projectComponents }) => {
  // ALL hooks declared before any early returns
  const { setCurrentTab } = useTabContext();
  const [selectedModuleTab, setSelectedModuleTab] = useState('solar');

  const handleModuleTabChange = (tab: string) => {
    setSelectedModuleTab(tab);
    setCurrentTab(`county-module-${tab}`);
  };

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

  if (
    !normalizedModules.solar.length &&
    !normalizedModules.bess.length &&
    !normalizedModules.datacenter.length &&
    fallbackCounties.length
  ) {
    const inferred = (fallbackCounties[0].module_used || selectedModule || 'solar').toLowerCase();
    if (inferred === 'bess') normalizedModules.bess = fallbackCounties;
    else if (inferred === 'datacenter') normalizedModules.datacenter = fallbackCounties;
    else normalizedModules.solar = fallbackCounties;
  }

  const moduleLabels: Record<string, string> = { solar: 'Solar', bess: 'BESS', datacenter: 'Data Center' };
  // Only the project's technologies (all three when the type is not known, e.g. older reports).
  const projectTypes = new Set([projectType, ...(projectComponents ?? [])].filter(Boolean).map((t) => String(t).toLowerCase()));
  const moduleOrder = ['solar', 'bess', 'datacenter'].filter((m) => !projectTypes.size || projectTypes.has(m));
  const initialModule = moduleOrder.includes(selectedModule) ? selectedModule : (moduleOrder[0] ?? 'solar');

  useEffect(() => {
    setSelectedModuleTab(initialModule);
    setCurrentTab(`county-module-${initialModule}`);
  }, [initialModule, setCurrentTab]);

  if (!data) {
    return (
      <div className="text-sm text-muted-foreground italic p-4">
        County sentiment data is not available.
      </div>
    );
  }

  if (!normalizedModules.solar.length && !normalizedModules.bess.length && !normalizedModules.datacenter.length) {
    return (
      <div className="text-sm text-muted-foreground italic p-4">
        No county sentiment data available for any module.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Tabs value={selectedModuleTab} onValueChange={handleModuleTabChange} className="w-full">
        {moduleOrder.length > 1 && (
          <TabsList className={`grid w-full gap-1 ${moduleOrder.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {moduleOrder.map((moduleName) => (
              <TabsTrigger key={moduleName} value={moduleName} className="text-sm">
                {moduleLabels[moduleName]}
              </TabsTrigger>
            ))}
          </TabsList>
        )}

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
