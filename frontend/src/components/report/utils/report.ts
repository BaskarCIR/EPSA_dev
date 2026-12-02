import { ConstraintMapApiData, LandOwnershipData } from "../types/reportSectionTypes";
export interface GeoJsonFeature {
    type: string;
    geometry: {
      type: string;
      coordinates: number[][];
    };
    properties: Record<string, any>;
  }
  
  export interface FullReportRequest {
    project_id: string;
    request_id?: string;
    force_refresh?: boolean;
    seed_urls?: string[];
  }
  
  export interface TaskTiming {
    time_taken: number;
    status: 'completed' | 'failed';
    priority: number;
    expected_duration?: number;
    error?: string;
  }
  
  export interface ExecutiveSummaryData {
    state_code: string;
    quick_facts: string[];
    energy_indicators: any[][];
    overview: string;
    power_mix: Record<string, number>;
    operational_capacity: {
      "Installed Power Capacity(Solar & Wind) (in MW)": number;
      "Installed Conventional and Non-Conventional Power Capacity(in MW)": number;
    };
    screenshot?: string;
  }
  
  export interface SectionData {
    data: ExecutiveSummaryData | LandOwnershipData | ConstraintMapApiData | Record<string, any>;
    timing: TaskTiming;
    error?: string;
  }
  
  export interface ReportProgress {
    completed: number;
    total: number;
  }
  
  export interface CompletionSummary {
    total_time: number;
    tasks: Record<string, TaskTiming>;
    total_tasks: number;
    successful_tasks: number;
    failed_tasks: number;
    performance_analysis: {
      avg_task_time: number;
      fastest_task: string;
      slowest_task: string;
    };
  }
  