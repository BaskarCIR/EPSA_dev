import { SECTION_CONFIGS, SectionType, TabConfig } from './sectionConfigs';

export interface ProcessableSection {
  id: string;
  tabId: string;
  sectionType: SectionType;
  isTab?: boolean;
  parentSectionId?: string;
  tabConfig?: TabConfig;
  layerGroups?: any[];
  processData?: any;
}

export interface SectionExecutionPlan {
  simpleAndChartSections: ProcessableSection[];
  tabbedScreenshotSections: ProcessableSection[];
  allFlattened: ProcessableSection[];
}

/**
 * Creates an execution plan for report sections based on their types
 * Simple sections and chart sections run first in parallel
 * Tabbed screenshot sections run after, with each tab treated as a separate section
 */
export function createSectionExecutionPlan(): SectionExecutionPlan {
  const simpleAndChartSections: ProcessableSection[] = [];
  const tabbedScreenshotSections: ProcessableSection[] = [];
  
  SECTION_CONFIGS.forEach(section => {
    // Convert section to processable format
    const processableSection: ProcessableSection = {
      id: section.id,
      tabId: section.tabId,
      sectionType: section.sectionType || 'simple',
      layerGroups: section.layerGroups,
      processData: section.processData
    };

    if (section.sectionType === 'simple' || section.sectionType === 'tabbed-charts') {
      // Simple sections and chart sections process normally
      simpleAndChartSections.push(processableSection);
    } 
    else if (section.sectionType === 'tabbed-screenshots' && section.tabs) {
      // For tabbed screenshot sections, create separate processable sections for each tab
      section.tabs.forEach(tab => {
        const tabSection: ProcessableSection = {
          id: `${section.id}-${tab.id}`, // e.g., "electrical-service-territory"
          tabId: `${section.tabId}-${tab.id}`, // e.g., "electrical-service-territory"
          sectionType: 'tabbed-screenshots',
          isTab: true,
          parentSectionId: section.id,
          tabConfig: tab,
          layerGroups: tab.layerGroups,
          processData: tab.processData
        };
        tabbedScreenshotSections.push(tabSection);
      });
    }
  });

  // Create flattened array for overall processing
  const allFlattened = [...simpleAndChartSections, ...tabbedScreenshotSections];

  return {
    simpleAndChartSections,
    tabbedScreenshotSections,
    allFlattened
  };
}

/**
 * Helper function to check if a section has tabs
 */
export function sectionHasTabs(sectionId: string): boolean {
  const section = SECTION_CONFIGS.find(s => s.id === sectionId);
  return section?.sectionType === 'tabbed-screenshots' && !!section.tabs;
}

/**
 * Helper function to get tabs for a section
 */
export function getSectionTabs(sectionId: string): TabConfig[] {
  const section = SECTION_CONFIGS.find(s => s.id === sectionId);
  return section?.tabs || [];
}

/**
 * Helper function to check if processing should wait for simple sections
 */
export function shouldWaitForSimpleSections(sectionType: SectionType): boolean {
  return sectionType === 'tabbed-screenshots';
}

/**
 * Debug function to log the execution plan
 */
export function logExecutionPlan(): void {
  const plan = createSectionExecutionPlan();
  
  console.log('📋 Section Execution Plan:');
  console.log('');
  
  console.log('🟢 Phase 1 - Simple & Chart Sections (Parallel):');
  plan.simpleAndChartSections.forEach((section, index) => {
    console.log(`  ${index + 1}. ${section.id} (${section.sectionType})`);
  });
  
  console.log('');
  console.log('🔄 Phase 2 - Tabbed Screenshot Sections (Sequential):');
  plan.tabbedScreenshotSections.forEach((section, index) => {
    const tabInfo = section.isTab ? ` → Tab: ${section.tabConfig?.name}` : '';
    console.log(`  ${index + 1}. ${section.id} (${section.sectionType})${tabInfo}`);
  });
  
  console.log('');
  console.log(`📊 Total Sections: ${plan.allFlattened.length}`);
  console.log(`   Phase 1: ${plan.simpleAndChartSections.length} sections`);
  console.log(`   Phase 2: ${plan.tabbedScreenshotSections.length} sections`);
} 