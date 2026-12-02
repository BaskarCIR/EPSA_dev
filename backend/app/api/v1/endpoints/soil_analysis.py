import os
from fastapi import HTTPException
from pydantic import BaseModel
import json
from app.core.config import settings
from typing import Dict, Any, List, Optional, Tuple
import time
from datetime import datetime, timedelta
from sqlalchemy import text

# Import our centralized services
from app.services.cache_service import cache_service, cached
from app.services.database_service import database_service, DatabaseConnectionError
from app.services.logging_service import get_logger
from app.services.section_data_source_resolver import section_data_source_resolver

# Get logger from our centralized logging service
logger = get_logger(__name__)

class SoilRequest(BaseModel):
    geojson: Dict[str, Any]
    project_id: str
    project_type: Optional[str] = None

class SoilData(BaseModel):
    data: dict

# Static intros
intro_summaries = {
    "soil-analysis": "Based on the detailed soil subsurface condition study completed with USDA Natural Resources Conservation Service data, we examined corrosivity, pH, hydric classification, K factor erodibility, and flooding frequency to determine bearing capacity, settlement risk, and the long term durability of site infrastructure. These findings guide the layout and thickness of access roads and crane pads, establish pile embedment depth and size, inform trench backfill and cable protection choices, and refine erosion control, storm water routing, and vegetative cover strategies, reducing construction risk, preserving structural integrity, and ensuring reliable solar array performance throughout the project life.",
    "corrosivity": "Soil corrosivity refers to the soil's ability to corrode metals, which can have significant implications for underground infrastructure such as cables and metal supports used in solar energy plants. Corrosivity of soil is typically categorized as low, moderate, or high. Low corrosivity poses minimal risk to metallic materials, moderate requires caution and potential protective measures, while high corrosivity demands significant mitigation to prevent rapid deterioration of metal structures.",
    "ph": "Soil pH is a measure of acidity or alkalinity on a 0–14 scale, where 7 is neutral; values below 5.5 are considered strongly acidic, 5.5–7.5 are neutral to slightly acidic, and above 7.5 are alkaline. For solar energy plants, acidic soils can accelerate corrosion of steel piles and degrade concrete, neutral soils generally support standard foundations and vegetation control, while alkaline soils may cause scaling on concrete and reduce nutrient availability for groundcover. Understanding site pH allows engineers to select appropriate coatings, concrete mixes, and soil amendments, ensuring long term stability of mounting structures, reliable cable trench performance, and manageable vegetation under and around the array.",
    "hydric": "A hydric rating describes soil saturation and anaerobic conditions that guide foundation and access design for solar projects. Hydric soils with 100 percent hydric components stay saturated most of the year and call for elevated piles, thicker road sections, and careful construction timing; predominantly hydric soils with 66 to 99 percent hydric material remain wet much of the time and require subgrade improvement or geosynthetic reinforcement; partially hydric soils with 33 to 65 percent hydric material are intermittently wet and can be managed with targeted drainage and limited soil treatment; predominantly nonhydric soils with 1 to 32 percent hydric material drain reasonably well but may still need isolated drains; nonhydric soils with less than 1 percent hydric material stay dry and provide ideal bearing conditions. Knowing the hydric class early prevents settlement, avoids waterlogging of inverter pads, and supports reliable solar plant operation throughout the project life.",
    "kfactor": "The K-factor, or soil erodibility factor, quantifies the susceptibility of soil to erosion by water and ranges from 0.02 to 0.69. This measure is critical in land development planning, including solar energy projects, because it indicates how easily soil particles can be detached and transported by rainfall or runoff. K-factor ratings are divided as follows: low K (0.02–0.25) soils are highly resistant to erosion, moderate K (0.25–0.45) soils have average resistance, and high K (0.45–0.69) soils are most prone to erosion. In the context of solar energy projects, understanding the K-factor is essential—highly erodible soils can lead to infrastructure instability, increased maintenance costs, and potential environmental impacts if not properly managed.",
    "flooding": "Flooding frequency refers to how often an area is subject to flooding events. It is typically classified into categories: none (no flooding), very rare (almost never floods), rare (floods once every few decades), occasional (floods once every few years), frequent (floods almost annually), and very frequent (floods multiple times each year). These categorizations are important for land use planning. For solar energy plants, flooding can damage equipment, disrupt operations, and increase maintenance costs, making low-flood-risk land highly preferable for such projects.",
    "water_table": "\"Water table\" refers to a saturated zone in the soil. It occurs during speicified months. Estimates of the upeer limit are based mainly on observations of the water table at selected sites and on evidence of a saturated zone, namely grayish colors (redoximorphic features) in the soil. A saturated zone that lasts for less than a month is not considered a water table.",
    "bedrock_depth": "The term bedrock in soil survey refers to a continuous root and water restrictive layer of rock that occurs within the soil profile.\n\n\n\nThere are many types of restricitions that can occur within the soil profile but this theme only includes the three restrictions that use the term bedrock. These are:\n\n1) Lithihc Bedrock\n\n2) Paralithic Bedrock\n\n3) Densic Bedrock\n\n\n\nIf mor ethan one type of bedrock is described for an individual soil type, the depth to the shallowest one is given. If no bedrock is described in a map unit, it is represented by the \"greater than 200\" depth class.",
    "farmland_classification": "Farmland classification identifies map units as prime farmland, farmland of statewide importance, farmland of local importance, or unique farmland. It identifies the location and extent of the soils that are best suited to food, feed, fiber, forage and oilseed crops. NRCS policy and procedures on prime and unique farmlands are published in the \"Federal Register,\" Vol. 43, Np. 21, January 31, 1978.",
    "hydrologic_group": "Hydrologic soil groups are based on estimates of runoff potential. Soils are assigned to one of four groups according to the rate of water infiltration when the soils are not protected by vegetation, are thoroughly wet, and receive precipitation from long-duration storms"
}

# Engineering knowledge base for soil analysis
SOIL_ANALYSIS_TEMPLATES = {
    "soil-analysis": {
        "data_analysis_template": "Site analysis indicates the presence of {dominant_soils} covering {total_area} acres, with {primary_soil} representing the most prevalent soil type at {primary_percentage}% of the area of interest.",
        "fallback": "The site contains the following dominant soil types: {soil_types}."
    },
    "corrosivity": {
        "data_analysis_template": "Review of available data shows soil corrosivity distribution with {high_corrosive}% high corrosivity, {moderate_corrosive}% moderate corrosivity, and {low_corrosive}% low corrosivity areas across the site.",
        "recommendations": {
            "high": [
                "Implement comprehensive corrosion protection systems for all underground metal components",
                "Use sacrificial anodes and impressed current cathodic protection where appropriate",
                "Consider alternative non-metallic materials for critical infrastructure components"
            ],
            "moderate": [
                "Apply protective coatings to underground metal components",
                "Monitor soil moisture levels and implement drainage improvements",
                "Use corrosion-resistant materials for critical infrastructure"
            ],
            "low": [
                "Standard corrosion protection measures are sufficient",
                "Regular inspection and maintenance protocols recommended",
                "Monitor for any changes in soil conditions over time"
            ]
        }
    },
    "ph": {
        "data_analysis_template": "Assessment confirms soil pH distribution with {highlyAcidic}% acidic (< 6.1), {moderatelyAcidic}% slightly acidic (6.1–6.6), {neutral}% neutral (6.6–7.4), {moderatelyAlkaline}% slightly/moderately alkaline (7.4–8.5), and {highlyAlkaline}% strongly alkaline (≥ 8.5) across the project area.",
        "recommendations": {
            "acidic": [
                "Use acid-resistant concrete mixes and protective coatings for foundations",
                "Implement soil amendments to neutralize acidity in critical areas",
                "Select corrosion-resistant materials for steel components"
            ],
            "neutral": [
                "Standard foundation materials and construction practices are suitable",
                "Monitor pH levels during construction and operation",
                "Maintain soil stability through proper drainage and erosion control"
            ],
            "alkaline": [
                "Use alkali-resistant concrete and protective coatings",
                "Implement soil amendments for critical foundation areas",
                "Monitor for concrete scaling and implement preventive measures"
            ]
        }
    },
    "hydric": {
        "data_analysis_template": "Site analysis indicates hydric soil distribution with {hydric}% hydric soils, {partially_hydric}% partially hydric soils, and {non_hydric}% non-hydric soils across the area of interest.",
        "recommendations": {
            "high_hydric": [
                "Implement comprehensive drainage systems and elevated foundations",
                "Use geosynthetic reinforcement for access roads and crane pads",
                "Plan construction activities during dry periods and implement dewatering systems"
            ],
            "moderate_hydric": [
                "Install targeted drainage systems in low-lying areas",
                "Use subgrade improvement techniques for access roads",
                "Consider elevated equipment platforms for critical infrastructure"
            ],
            "low_hydric": [
                "Standard foundation and drainage design is appropriate",
                "Monitor soil moisture during construction",
                "Implement basic erosion control measures"
            ]
        }
    },
    "kfactor": {
        "data_analysis_template": "Review of available data shows soil erodibility distribution with {high_erodible}% highly erodible soils, {moderate_erodible}% moderately erodible soils, and {low_erodible}% low erodibility soils across the site.",
        "recommendations": {
            "high_erodible": [
                "Implement comprehensive erosion control measures including silt fences and sediment basins",
                "Use soil stabilization techniques and geosynthetic reinforcement",
                "Design stormwater management systems to minimize soil disturbance"
            ],
            "moderate_erodible": [
                "Apply standard erosion control measures and monitoring protocols",
                "Use soil reinforcement in critical areas",
                "Implement proper stormwater drainage and sediment control"
            ],
            "low_erodible": [
                "Standard erosion control measures are sufficient",
                "Monitor soil stability during construction",
                "Maintain vegetative cover and implement basic erosion control"
            ]
        }
    },
    "flooding": {
        "data_analysis_template": "Assessment confirms flooding frequency distribution with {frequent_flood}% frequent flooding areas, {occasional_flood}% occasional flooding areas, and {rare_flood}% rare flooding areas across the project site.",
        "recommendations": {
            "high_flood": [
                "Design elevated foundations and equipment platforms above flood levels",
                "Implement comprehensive flood mitigation and drainage systems",
                "Use flood-resistant materials and equipment for critical infrastructure"
            ],
            "moderate_flood": [
                "Implement flood protection measures for critical equipment",
                "Design proper drainage systems and stormwater management",
                "Consider elevated platforms for sensitive electrical equipment"
            ],
            "low_flood": [
                "Standard foundation and drainage design is appropriate",
                "Monitor weather conditions and implement basic flood protection",
                "Maintain proper drainage systems and stormwater management"
            ]
        }
    },
    "water_table": {
        "data_analysis_template": "Summarize groundwater depth categories and identify zones that may need drainage, fill stabilization, or modified foundation design.",
        "recommendations": {
          "shallow": [
            "Expect wet excavation conditions; schedule work during dry periods or plan for temporary dewatering",
            "Use suitable backfill to prevent heaving or loss of strength in saturated soils",
            "Increase pad elevation or import engineered fill to maintain bearing capacity above saturation"
          ],
          "moderate": [
            "Assess local variations in groundwater and verify stability of subgrade soils after rainfall",
            "Install edge drains or shallow intercept trenches where seepage may occur",
            "Select compaction methods suited for moderately moist conditions to prevent pumping or rutting"
          ],
          "deep": [
            "Typical excavation and foundation operations can proceed without groundwater interference",
            "Ensure normal surface drainage away from slopes and foundations to maintain dry conditions",
            "Verify groundwater levels through seasonal records before finalizing excavation depth"
          ]
        }
      },
    "bedrock_depth": {
        "data_analysis_template": "Summarize bedrock depth categories and identify zones that may need excavation method, foundation bearing type, and grading volume estimation.",
        "recommendations": {
          "shallow": [
            "Expect early encounter with rock during grading or trenching; factor in ripping or blasting needs",
            "Confirm allowable bearing capacity for shallow footings on rock to reduce over-excavation",
            "Plan for potential elevation adjustments to minimize costly rock removal"
          ],
          "moderate": [
            "Anticipate mixed soil and rock layers requiring variable excavation methods across the site",
            "Verify consistency of subsurface profiles with test pits or borings before large-scale grading",
            "Adjust cut-and-fill balance and machinery selection for moderate hardness conditions"
          ],
          "deep": [
            "Standard earth excavation and compaction methods are generally sufficient",
            "Rock excavation is unlikely; focus on controlling settlement and ensuring stable bearing soils",
            "Confirm subsurface depth variations at structure locations to prevent unexpected over-excavation"
          ]
        }
    },
    "farmland_classification": {
        "data_analysis_template": "",
        "recommendations": {
            "prime": [
                "Coordinate with agencies for FPPA compliance and mitigation",
                "Document avoidance/minimization of prime soils in siting decisions",
                "Engage stakeholders early for permitting expectations"
            ],
            "statewide": [
                "Assess state-level farmland policies and potential mitigation",
                "Consider layout alternatives to reduce impacts",
                "Maintain clear documentation of constraints in approvals"
            ],
            "local": [
                "Consult local agricultural agencies on designation implications",
                "Prioritize co-location or disturbed lands where possible",
                "Track any county-specific review requirements"
            ],
            "unique": [
                "Evaluate crop-specific uniqueness and associated protections",
                "Coordinate early with planning authorities on mitigation paths",
                "Assess feasibility of avoidance where practicable"
            ],
            "other": [
                "No special farmland constraints identified from designations",
                "Proceed with standard environmental and land use reviews",
                "Retain documentation confirming lack of protected designations"
            ]
        }
    },
    "hydrologic_group": {
        "data_analysis_template": "Hydrologic Soil Group distribution is {A}% A, {B}% B, {C}% C, {D}% D, {A_D}% A/D, {B_D}% B/D, and {C_D}% C/D. Dual classes act like the first letter when drained and like D when undrained.",
        "recommendations": {
            "A": [
                "Use infiltration first practices",
                "Keep soils vegetated and undisturbed",
                "Use smaller distributed controls"
            ],
            "B": [
                "Mix infiltration and detention",
                "Size controls for moderate runoff",
                "Add basic erosion protection"
            ],
            "C": [
                "Prioritize detention and controlled release",
                "Harden outlets and channels",
                "Use underdrains if infiltration is needed"
            ],
            "D": [
                "Design for high runoff and ponding",
                "Plan strong conveyance and erosion control",
                "Minimize disturbance and phase grading"
            ],
            "A_D": [
                "Treat as A only if drainage is confirmed",
                "If uncertain assume D behavior",
                "Use underdrains for critical areas"
            ],
            "B_D": [
                "Treat as B only if drainage is confirmed",
                "If uncertain assume D behavior",
                "Use detention first where practical"
            ],
            "C_D": [
                "Treat as C only if drainage is confirmed",
                "If uncertain assume D behavior",
                "Avoid relying on infiltration without drains"
            ]
        }
    }
}

def safe_float_conversion(value, default=0.0):
    """
    Safely convert a value to float, handling 'null' strings and other edge cases.
    """
    if value is None or value == "null" or value == "":
        return default
    try:
        return float(value)
    except (ValueError, TypeError):
        return default

def analyze_soil_data_patterns(soil_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Analyze soil data patterns to determine the most appropriate recommendations
    based on the distribution of soil characteristics.
    """
    analysis_results = {}
    
    for key, data in soil_data.items():
        if key == "soil-analysis":
            # Handle soil analysis separately
            continue
            
        analysis_results[key] = {
            "dominant_characteristic": None,
            "risk_level": "low",
            "percentage_breakdown": {}
        }
        
        if key == "corrosivity":
            dist = data.get("corrosivityDistribution", {})
            high = safe_float_conversion(dist.get("high", 0))
            moderate = safe_float_conversion(dist.get("moderate", 0))
            low = safe_float_conversion(dist.get("low", 0))
            
            analysis_results[key]["percentage_breakdown"] = {
                "high_corrosive": high,
                "moderate_corrosive": moderate,
                "low_corrosive": low
            }
            
            if high > 30:
                analysis_results[key]["dominant_characteristic"] = "high"
                analysis_results[key]["risk_level"] = "high"
            elif moderate > 40 or (moderate > 20 and high > 10):
                analysis_results[key]["dominant_characteristic"] = "moderate"
                analysis_results[key]["risk_level"] = "moderate"
            else:
                analysis_results[key]["dominant_characteristic"] = "low"
                analysis_results[key]["risk_level"] = "low"
                
        elif key == "ph":
            dist = data.get("phDistribution", {})
            acidic = safe_float_conversion(dist.get("highlyAcidic", 0)) + safe_float_conversion(dist.get("moderatelyAcidic", 0))
            neutral = safe_float_conversion(dist.get("neutral", 0))
            alkaline = safe_float_conversion(dist.get("moderatelyAlkaline", 0)) + safe_float_conversion(dist.get("highlyAlkaline", 0))
            
            analysis_results[key]["percentage_breakdown"] = {
                "acidic": acidic,
                "neutral": neutral,
                "alkaline": alkaline
            }
            
            if acidic > 30:
                analysis_results[key]["dominant_characteristic"] = "acidic"
                analysis_results[key]["risk_level"] = "high"
            elif alkaline > 30:
                analysis_results[key]["dominant_characteristic"] = "alkaline"
                analysis_results[key]["risk_level"] = "moderate"
            else:
                analysis_results[key]["dominant_characteristic"] = "neutral"
                analysis_results[key]["risk_level"] = "low"
                
        elif key == "hydric":
            dist = data.get("hydricDistribution", {})
            hydric = safe_float_conversion(dist.get("fullyHydric", 0)) + safe_float_conversion(dist.get("predominantlyHydric", 0))
            partially_hydric = safe_float_conversion(dist.get("partiallyHydric", 0))
            non_hydric = safe_float_conversion(dist.get("slightlyHydric", 0)) + safe_float_conversion(dist.get("nonHydric", 0))
            
            analysis_results[key]["percentage_breakdown"] = {
                "hydric": hydric,
                "partially_hydric": partially_hydric,
                "non_hydric": non_hydric
            }
            
            if hydric > 30:
                analysis_results[key]["dominant_characteristic"] = "high_hydric"
                analysis_results[key]["risk_level"] = "high"
            elif partially_hydric > 40 or (partially_hydric > 20 and hydric > 10):
                analysis_results[key]["dominant_characteristic"] = "moderate_hydric"
                analysis_results[key]["risk_level"] = "moderate"
            else:
                analysis_results[key]["dominant_characteristic"] = "low_hydric"
                analysis_results[key]["risk_level"] = "low"
                
        elif key == "kfactor":
            dist = data.get("kFactorDistribution", {})
            high_erodible = safe_float_conversion(dist.get("highErodibility", 0)) + safe_float_conversion(dist.get("veryHighErodibility", 0))
            moderate_erodible = safe_float_conversion(dist.get("moderateErodibility", 0))
            low_erodible = safe_float_conversion(dist.get("lowErodibility", 0)) + safe_float_conversion(dist.get("veryLowErodibility", 0))
            
            analysis_results[key]["percentage_breakdown"] = {
                "high_erodible": high_erodible,
                "moderate_erodible": moderate_erodible,
                "low_erodible": low_erodible
            }
            
            if high_erodible > 30:
                analysis_results[key]["dominant_characteristic"] = "high_erodible"
                analysis_results[key]["risk_level"] = "high"
            elif moderate_erodible > 40 or (moderate_erodible > 20 and high_erodible > 10):
                analysis_results[key]["dominant_characteristic"] = "moderate_erodible"
                analysis_results[key]["risk_level"] = "moderate"
            else:
                analysis_results[key]["dominant_characteristic"] = "low_erodible"
                analysis_results[key]["risk_level"] = "low"
                
        elif key == "flooding":
            dist = data.get("floodingDistribution", {})
            frequent_flood = safe_float_conversion(dist.get("frequent", 0)) + safe_float_conversion(dist.get("veryFrequent", 0))
            occasional_flood = safe_float_conversion(dist.get("occasional", 0))
            rare_flood = safe_float_conversion(dist.get("rare", 0)) + safe_float_conversion(dist.get("none", 0))
            
            analysis_results[key]["percentage_breakdown"] = {
                "frequent_flood": frequent_flood,
                "occasional_flood": occasional_flood,
                "rare_flood": rare_flood
            }
            
            if frequent_flood > 20:
                analysis_results[key]["dominant_characteristic"] = "high_flood"
                analysis_results[key]["risk_level"] = "high"
            elif occasional_flood > 30 or (occasional_flood > 15 and frequent_flood > 5):
                analysis_results[key]["dominant_characteristic"] = "moderate_flood"
                analysis_results[key]["risk_level"] = "moderate"
            else:
                analysis_results[key]["dominant_characteristic"] = "low_flood"
                analysis_results[key]["risk_level"] = "low"

        elif key == "hydrologic_group":
            dist = data.get("hydrologicGroupDistribution", {})
            a_pct = safe_float_conversion(dist.get("A", 0))
            b_pct = safe_float_conversion(dist.get("B", 0))
            c_pct = safe_float_conversion(dist.get("C", 0))
            d_pct = safe_float_conversion(dist.get("D", 0))
            a_d_pct = safe_float_conversion(dist.get("A_D", 0))
            b_d_pct = safe_float_conversion(dist.get("B_D", 0))
            c_d_pct = safe_float_conversion(dist.get("C_D", 0))

            analysis_results[key]["percentage_breakdown"] = {
                "A": a_pct,
                "B": b_pct,
                "C": c_pct,
                "D": d_pct,
                "A_D": a_d_pct,
                "B_D": b_d_pct,
                "C_D": c_d_pct
            }

            # Determine dominant and risk
            buckets = [
                (a_pct, "A", "low"),
                (b_pct, "B", "moderate"),
                (c_pct, "C", "moderate"),
                (d_pct, "D", "high"),
                (a_d_pct, "A_D", "high"),
                (b_d_pct, "B_D", "high"),
                (c_d_pct, "C_D", "high")
            ]
            dominant_tuple = max(buckets, key=lambda x: x[0])
            analysis_results[key]["dominant_characteristic"] = dominant_tuple[1]
            analysis_results[key]["risk_level"] = dominant_tuple[2]
    
    return analysis_results

def generate_intelligent_soil_summary(soil_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Generate intelligent soil summary using engineering knowledge and data analysis patterns.
    This replaces the OpenAI dependency with a rule-based expert system.
    """
    # Analyze soil data patterns
    pattern_analysis = analyze_soil_data_patterns(soil_data)
    
    final = {}
    
    for key in soil_data:
        analysis = {
            "intro_summary": intro_summaries.get(key, ""),
            "data_analysis": ""
        }
        
        if key == "soil-analysis":
            # Handle soil analysis
            soil_types = soil_data[key].get("dominantSoilTypes", [])
            total_area = soil_data[key].get("totalArea", "0")
            
            if soil_types:
                primary_soil = soil_types[0]["name"]
                primary_percentage = soil_types[0]["percentage"]
                types_str = ", ".join(f"{st['name']} ({st['percentage']}%)" for st in soil_types[:3])
                
                analysis["data_analysis"] = SOIL_ANALYSIS_TEMPLATES[key]["data_analysis_template"].format(
                    dominant_soils=types_str,
                    total_area=total_area,
                    primary_soil=primary_soil,
                    primary_percentage=primary_percentage
                )
            else:
                analysis["data_analysis"] = f"Site analysis indicates a total area of {total_area} acres with soil data available for analysis."
                
        elif key in ["corrosivity", "ph", "hydric", "kfactor", "flooding", "hydrologic_group"]:
            # Handle other soil characteristics
            pattern = pattern_analysis.get(key, {})
            breakdown = pattern.get("percentage_breakdown", {})
            dominant = pattern.get("dominant_characteristic", "low")
            
            # Generate data analysis
            if key == "ph":
                # Build a dynamic sentence aligned with legend buckets
                ph_dist_src = soil_data.get("ph", {}).get("phDistribution", {})
                highly_acidic = safe_float_conversion(ph_dist_src.get("highlyAcidic", 0.0))
                moderately_acidic = safe_float_conversion(ph_dist_src.get("moderatelyAcidic", 0.0))
                neutral = safe_float_conversion(ph_dist_src.get("neutral", 0.0))
                moderately_alkaline = safe_float_conversion(ph_dist_src.get("moderatelyAlkaline", 0.0))
                highly_alkaline = safe_float_conversion(ph_dist_src.get("highlyAlkaline", 0.0))

                parts: list[str] = []
                if highly_acidic > 0:
                    parts.append(f"{highly_acidic:.2f}% acidic (< 6.1)")
                if moderately_acidic > 0:
                    parts.append(f"{moderately_acidic:.2f}% slightly acidic (6.1–6.6)")
                if neutral > 0:
                    parts.append(f"{neutral:.2f}% neutral (6.6–7.4)")
                if moderately_alkaline > 0:
                    parts.append(f"{moderately_alkaline:.2f}% slightly/moderately alkaline (7.4–8.5)")
                if highly_alkaline > 0:
                    parts.append(f"{highly_alkaline:.2f}% strongly alkaline (≥ 8.5)")

                if parts:
                    # Join with commas and 'and' for the last item
                    if len(parts) == 1:
                        dist_text = parts[0]
                    elif len(parts) == 2:
                        dist_text = " and ".join(parts)
                    else:
                        dist_text = ", ".join(parts[:-1]) + ", and " + parts[-1]
                    # Determine dominant category label for clarity
                    buckets = [
                        (highly_acidic, "Acidic (< 6.1)"),
                        (moderately_acidic, "Slightly Acidic (6.1–6.6)"),
                        (neutral, "Neutral (6.6–7.4)"),
                        (moderately_alkaline, "Slightly/Moderately Alkaline (7.4–8.5)"),
                        (highly_alkaline, "Strongly Alkaline (≥ 8.5)")
                    ]
                    dominant_label = max(buckets, key=lambda x: x[0])[1]
                    analysis["data_analysis"] = (
                        f"Assessment confirms soil pH distribution with {dist_text} across the project area. "
                        f"Dominant category: {dominant_label}."
                    )
                else:
                    analysis["data_analysis"] = (
                        "Assessment confirms soil pH distribution could not be determined from available data."
                    )
            elif key == "hydric":
                # Dynamic hydric text using present buckets only
                hydric_src = soil_data.get("hydric", {}).get("hydricDistribution", {})
                fully_hydric = safe_float_conversion(hydric_src.get("fullyHydric", 0.0))
                predominantly_hydric = safe_float_conversion(hydric_src.get("predominantlyHydric", 0.0))
                partially_hydric = safe_float_conversion(hydric_src.get("partiallyHydric", 0.0))
                slightly_hydric = safe_float_conversion(hydric_src.get("slightlyHydric", 0.0))
                non_hydric = safe_float_conversion(hydric_src.get("nonHydric", 0.0))

                parts_h: list[str] = []
                if fully_hydric > 0:
                    parts_h.append(f"{fully_hydric:.2f}% fully hydric")
                if predominantly_hydric > 0:
                    parts_h.append(f"{predominantly_hydric:.2f}% predominantly hydric")
                if partially_hydric > 0:
                    parts_h.append(f"{partially_hydric:.2f}% partially hydric")
                if slightly_hydric > 0:
                    parts_h.append(f"{slightly_hydric:.2f}% slightly hydric")
                if non_hydric > 0:
                    parts_h.append(f"{non_hydric:.2f}% non-hydric")

                if parts_h:
                    if len(parts_h) == 1:
                        dist_text_h = parts_h[0]
                    elif len(parts_h) == 2:
                        dist_text_h = " and ".join(parts_h)
                    else:
                        dist_text_h = ", ".join(parts_h[:-1]) + ", and " + parts_h[-1]
                    analysis["data_analysis"] = (
                        f"Assessment indicates hydric classification with {dist_text_h} across the project area."
                    )
                else:
                    analysis["data_analysis"] = (
                        "Assessment indicates hydric classification could not be determined from available data."
                    )
            elif key == "kfactor":
                # Dynamic K-factor (erodibility) text using present buckets only
                k_src = soil_data.get("kfactor", {}).get("kFactorDistribution", {})
                very_low = safe_float_conversion(k_src.get("veryLowErodibility", 0.0))
                low = safe_float_conversion(k_src.get("lowErodibility", 0.0))
                moderate = safe_float_conversion(k_src.get("moderateErodibility", 0.0))
                high = safe_float_conversion(k_src.get("highErodibility", 0.0))
                very_high = safe_float_conversion(k_src.get("veryHighErodibility", 0.0))

                parts_k: list[str] = []
                if very_low > 0:
                    parts_k.append(f"{very_low:.2f}% very low erodibility")
                if low > 0:
                    parts_k.append(f"{low:.2f}% low erodibility")
                if moderate > 0:
                    parts_k.append(f"{moderate:.2f}% moderate erodibility")
                if high > 0:
                    parts_k.append(f"{high:.2f}% high erodibility")
                if very_high > 0:
                    parts_k.append(f"{very_high:.2f}% very high erodibility")

                if parts_k:
                    if len(parts_k) == 1:
                        dist_text_k = parts_k[0]
                    elif len(parts_k) == 2:
                        dist_text_k = " and ".join(parts_k)
                    else:
                        dist_text_k = ", ".join(parts_k[:-1]) + ", and " + parts_k[-1]
                    analysis["data_analysis"] = (
                        f"K-factor analysis indicates {dist_text_k} across the project area."
                    )
                else:
                    analysis["data_analysis"] = (
                        "K-factor analysis could not be determined from available data."
                    )
            elif key == "flooding":
                # Dynamic flooding frequency sentence based on flood_class buckets
                f_src = soil_data.get("flooding", {}).get("floodingDistribution", {})
                none_v = safe_float_conversion(f_src.get("none", 0.0))
                rare_v = safe_float_conversion(f_src.get("rare", 0.0))
                occasional_v = safe_float_conversion(f_src.get("occasional", 0.0))
                frequent_v = safe_float_conversion(f_src.get("frequent", 0.0))
                very_freq_v = safe_float_conversion(f_src.get("veryFrequent", 0.0))

                parts_f: list[str] = []
                if none_v > 0:
                    parts_f.append(f"{none_v:.2f}% no flooding")
                if rare_v > 0:
                    parts_f.append(f"{rare_v:.2f}% rare flooding")
                if occasional_v > 0:
                    parts_f.append(f"{occasional_v:.2f}% occasional flooding")
                if frequent_v > 0:
                    parts_f.append(f"{frequent_v:.2f}% frequent flooding")
                if very_freq_v > 0:
                    parts_f.append(f"{very_freq_v:.2f}% very frequent flooding")

                if parts_f:
                    if len(parts_f) == 1:
                        dist_text_f = parts_f[0]
                    elif len(parts_f) == 2:
                        dist_text_f = " and ".join(parts_f)
                    else:
                        dist_text_f = ", ".join(parts_f[:-1]) + ", and " + parts_f[-1]
                    analysis["data_analysis"] = (
                        f"Flooding frequency indicates {dist_text_f} across the project area."
                    )
                else:
                    analysis["data_analysis"] = (
                        "Flooding frequency could not be determined from available data."
                    )
            elif key == "hydrologic_group":
                # Use the specified template sentence with explicit A_D/B_D/C_D
                hg_src = soil_data.get("hydrologic_group", {}).get("hydrologicGroupDistribution", {})
                A = safe_float_conversion(hg_src.get("A", 0.0))
                B = safe_float_conversion(hg_src.get("B", 0.0))
                C = safe_float_conversion(hg_src.get("C", 0.0))
                D = safe_float_conversion(hg_src.get("D", 0.0))
                A_D = safe_float_conversion(hg_src.get("A_D", 0.0))
                B_D = safe_float_conversion(hg_src.get("B_D", 0.0))
                C_D = safe_float_conversion(hg_src.get("C_D", 0.0))

                analysis["data_analysis"] = (
                    "Hydrologic Soil Group distribution is "
                    f"{A:.2f}% A, {B:.2f}% B, {C:.2f}% C, {D:.2f}% D, "
                    f"{A_D:.2f}% A/D, {B_D:.2f}% B/D, and {C_D:.2f}% C/D. "
                    "Dual classes act like the first letter when drained and like D when undrained."
                )
            else:
                template = SOIL_ANALYSIS_TEMPLATES[key]["data_analysis_template"]
                # Format percentages to 2 decimals to avoid float artifacts in UI
                rounded_breakdown = {}
                for k, v in breakdown.items():
                    try:
                        rounded_breakdown[k] = f"{safe_float_conversion(v):.2f}"
                    except Exception:
                        rounded_breakdown[k] = str(v)
                analysis["data_analysis"] = template.format(**rounded_breakdown)
            
            # Generate recommendations based on dominant characteristic
            recommendations = SOIL_ANALYSIS_TEMPLATES[key]["recommendations"].get(dominant, [])
            if not recommendations:
                # Fallback to risk level
                risk_level = pattern.get("risk_level", "low")
                if risk_level == "high":
                    recommendations = SOIL_ANALYSIS_TEMPLATES[key]["recommendations"].get("high", [])
                elif risk_level == "moderate":
                    recommendations = SOIL_ANALYSIS_TEMPLATES[key]["recommendations"].get("moderate", [])
                else:
                    recommendations = SOIL_ANALYSIS_TEMPLATES[key]["recommendations"].get("low", [])
            
            analysis["recommendations"] = recommendations
        elif key == "water_table":
            # Analyze water table depth values (wtdepannmin, typically in cm)
            values_list = soil_data.get("water_table", {}).get("values", [])
            shallow_pct = 0.0   # <= 50 cm
            moderate_pct = 0.0  # 50 - 150 cm
            deep_pct = 0.0      # > 150 cm

            for v in values_list:
                try:
                    depth_raw = v.get("value")
                    percent_raw = v.get("percent")
                    depth_cm = safe_float_conversion(depth_raw, default=None)

                    # Normalize percent possibly containing a % sign
                    if isinstance(percent_raw, str) and percent_raw.endswith("%"):
                        try:
                            percent_raw = float(percent_raw.strip().replace("%", ""))
                        except Exception:
                            percent_raw = None
                    pct = safe_float_conversion(percent_raw, default=0.0)

                    if depth_cm is None:
                        continue
                    if depth_cm <= 50:
                        shallow_pct += pct
                    elif 50 < depth_cm <= 150:
                        moderate_pct += pct
                    else:
                        deep_pct += pct
                except Exception:
                    continue

            # Build dynamic text
            parts_wt: list[str] = []
            if shallow_pct > 0:
                parts_wt.append(f"{shallow_pct:.2f}% shallow (≤ 0.5 m)")
            if moderate_pct > 0:
                parts_wt.append(f"{moderate_pct:.2f}% moderate (0.5–1.5 m)")
            if deep_pct > 0:
                parts_wt.append(f"{deep_pct:.2f}% deep (> 1.5 m)")

            if parts_wt:
                if len(parts_wt) == 1:
                    dist_text_wt = parts_wt[0]
                elif len(parts_wt) == 2:
                    dist_text_wt = " and ".join(parts_wt)
                else:
                    dist_text_wt = ", ".join(parts_wt[:-1]) + ", and " + parts_wt[-1]
                analysis["data_analysis"] = (
                    f"Water table depth distribution indicates {dist_text_wt} across the project area."
                )
            else:
                analysis["data_analysis"] = (
                    "Water table depth distribution could not be determined from available data."
                )

            # Determine dominant category for recommendations
            buckets_wt = [(shallow_pct, "shallow"), (moderate_pct, "moderate"), (deep_pct, "deep")]
            dominant = max(buckets_wt, key=lambda x: x[0])[1]
            analysis["recommendations"] = SOIL_ANALYSIS_TEMPLATES["water_table"]["recommendations"].get(dominant, [])

        elif key == "bedrock_depth":
            # Analyze bedrock depth values (brockdepmin, typically in cm)
            values_list = soil_data.get("bedrock_depth", {}).get("values", [])
            shallow_pct = 0.0   # <= 50 cm
            moderate_pct = 0.0  # 50 - 150 cm
            deep_pct = 0.0      # > 150 cm

            for v in values_list:
                try:
                    depth_raw = v.get("value")
                    percent_raw = v.get("percent")
                    depth_cm = safe_float_conversion(depth_raw, default=None)

                    if isinstance(percent_raw, str) and percent_raw.endswith("%"):
                        try:
                            percent_raw = float(percent_raw.strip().replace("%", ""))
                        except Exception:
                            percent_raw = None
                    pct = safe_float_conversion(percent_raw, default=0.0)

                    if depth_cm is None:
                        continue
                    if depth_cm <= 50:
                        shallow_pct += pct
                    elif 50 < depth_cm <= 150:
                        moderate_pct += pct
                    else:
                        deep_pct += pct
                except Exception:
                    continue

            parts_bd: list[str] = []
            if shallow_pct > 0:
                parts_bd.append(f"{shallow_pct:.2f}% shallow (≤ 0.5 m)")
            if moderate_pct > 0:
                parts_bd.append(f"{moderate_pct:.2f}% moderate (0.5–1.5 m)")
            if deep_pct > 0:
                parts_bd.append(f"{deep_pct:.2f}% deep (> 1.5 m)")

            if parts_bd:
                if len(parts_bd) == 1:
                    dist_text_bd = parts_bd[0]
                elif len(parts_bd) == 2:
                    dist_text_bd = " and ".join(parts_bd)
                else:
                    dist_text_bd = ", ".join(parts_bd[:-1]) + ", and " + parts_bd[-1]
                analysis["data_analysis"] = (
                    f"Bedrock depth distribution indicates {dist_text_bd} across the project area."
                )
            else:
                analysis["data_analysis"] = (
                    "Bedrock depth distribution could not be determined from available data."
                )

            buckets_bd = [(shallow_pct, "shallow"), (moderate_pct, "moderate"), (deep_pct, "deep")]
            dominant = max(buckets_bd, key=lambda x: x[0])[1]
            analysis["recommendations"] = SOIL_ANALYSIS_TEMPLATES["bedrock_depth"]["recommendations"].get(dominant, [])

        elif key == "farmland_classification":
            # Analyze farmland designation values (farmlndcl - text categories)
            values_list = soil_data.get("farmland_classification", {}).get("values", [])
            buckets = {
                "prime": 0.0,
                "statewide": 0.0,
                "local": 0.0,
                "unique": 0.0,
                "other": 0.0
            }

            for v in values_list:
                try:
                    cls_raw = str(v.get("value", "")).lower()
                    percent_raw = v.get("percent")
                    if isinstance(percent_raw, str) and percent_raw.endswith("%"):
                        try:
                            percent_raw = float(percent_raw.strip().replace("%", ""))
                        except Exception:
                            percent_raw = None
                    pct = safe_float_conversion(percent_raw, default=0.0)

                    if "prime" in cls_raw:
                        buckets["prime"] += pct
                    elif "statewide" in cls_raw:
                        buckets["statewide"] += pct
                    elif "local" in cls_raw:
                        buckets["local"] += pct
                    elif "unique" in cls_raw:
                        buckets["unique"] += pct
                    else:
                        buckets["other"] += pct
                except Exception:
                    continue

            parts_fl: list[str] = []
            if buckets["prime"] > 0:
                parts_fl.append(f"{buckets['prime']:.2f}% prime farmland")
            if buckets["statewide"] > 0:
                parts_fl.append(f"{buckets['statewide']:.2f}% statewide importance")
            if buckets["local"] > 0:
                parts_fl.append(f"{buckets['local']:.2f}% local importance")
            if buckets["unique"] > 0:
                parts_fl.append(f"{buckets['unique']:.2f}% unique farmland")
            if buckets["other"] > 0:
                parts_fl.append(f"{buckets['other']:.2f}% other/not rated")

            if parts_fl:
                if len(parts_fl) == 1:
                    dist_text_fl = parts_fl[0]
                elif len(parts_fl) == 2:
                    dist_text_fl = " and ".join(parts_fl)
                else:
                    dist_text_fl = ", ".join(parts_fl[:-1]) + ", and " + parts_fl[-1]
                analysis["data_analysis"] = (
                    f"Farmland classification indicates {dist_text_fl} within the area of interest."
                )
            else:
                analysis["data_analysis"] = (
                    "Farmland classification could not be determined from available data."
                )

            dominant = max([
                (buckets["prime"], "prime"),
                (buckets["statewide"], "statewide"),
                (buckets["local"], "local"),
                (buckets["unique"], "unique"),
                (buckets["other"], "other")
            ], key=lambda x: x[0])[1]
            analysis["recommendations"] = SOIL_ANALYSIS_TEMPLATES["farmland_classification"]["recommendations"].get(dominant, [])
            
        final[key] = analysis
    
    return final

def process_soil_features(features: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Process soil features to generate the summary data structure required for AI analysis.
    
    Args:
        features (List[Dict[str, Any]]): List of soil features from database
        
    Returns:
        Dict containing processed soil data in the required format
    """
    if not features:
        logger.warning("No soil features provided to process_soil_features")
        return {}
        
    logger.info(f"Processing {len(features)} soil features")
        
    # Calculate total area
    total_area = 0
    for feature in features:
        acres = feature["properties"].get("Acres_in_AOI")
        if acres is not None:
            try:
                total_area += float(acres)
            except (ValueError, TypeError):
                logger.warning(f"Invalid Acres_in_AOI value: {acres}, treating as null")
                continue
    
    # Process soil analysis data
    soil_types = []
    for i, feature in enumerate(features):
        try:
            props = feature["properties"]
            muname = props.get("muname")
            percent_aoi = props.get("Percent_of_AOI")
            
            # Include features even with missing data, but mark appropriately
            if muname is None:
                muname = "Unknown"
                logger.debug(f"Feature {i} has missing soil name, using 'Unknown'")
                
            if percent_aoi is None:
                logger.debug(f"Feature {i} has missing percentage data, using null")
                percent_str = "null"
            else:
                try:
                    percent_float = float(percent_aoi)
                    if percent_float <= 0:
                        logger.debug(f"Feature {i} has zero or negative percentage, using null")
                        percent_str = "null"
                    else:
                        percent_str = str(percent_float)
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has invalid percentage value: {percent_aoi}, using null")
                    percent_str = "null"
                
            soil_types.append({
                "name": str(muname),
                "percentage": percent_str
            })
        except Exception as e:
            logger.warning(f"Error processing soil type for feature {i}: {str(e)}")
            continue
    
    # Sort soil types by percentage in descending order
    # Handle "null" values by treating them as 0.0 for sorting purposes
    def get_sort_key(soil_type):
        percentage = soil_type["percentage"]
        if percentage == "null":
            return 0.0
        try:
            return float(percentage)
        except (ValueError, TypeError):
            return 0.0
    
    soil_types.sort(key=get_sort_key, reverse=True)
    
    # Process corrosivity data
    corrosivity_dist = {"high": "0.0", "moderate": "0.0", "low": "0.0", "notRated": "0.0"}
    for i, feature in enumerate(features):
        try:
            rating_raw = feature["properties"].get("corsteel_rating")
            percent_aoi = feature["properties"].get("Percent_of_AOI")
            
            # Handle missing data by including in notRated category
            if rating_raw is None:
                logger.debug(f"Feature {i} has missing corrosivity rating, adding to notRated")
                rating = "notRated"
            else:
                rating = rating_raw.lower()
                if rating not in corrosivity_dist:
                    rating = "notRated"
                    
            if percent_aoi is None:
                logger.debug(f"Feature {i} has missing percentage data for corrosivity, using 0")
                percent_float = 0
            else:
                try:
                    percent_float = float(percent_aoi)
                    if percent_float <= 0:
                        logger.debug(f"Feature {i} has zero or negative percentage for corrosivity, using 0")
                        percent_float = 0
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has invalid percentage value for corrosivity: {percent_aoi}, using 0")
                    percent_float = 0
                    
            # Accumulate the percentage values for each rating category
            current_value = safe_float_conversion(corrosivity_dist[rating])
            corrosivity_dist[rating] = str(current_value + percent_float)
        except Exception as e:
            logger.warning(f"Error processing corrosivity for feature {i}: {str(e)}")
            continue
            
    # Process pH data
    ph_dist = {
        "highlyAcidic": "0.0",
        "moderatelyAcidic": "0.0",
        "neutral": "0.0",
        "moderatelyAlkaline": "0.0",
        "highlyAlkaline": "0.0",
        "notRated": "0.0"
    }
    for i, feature in enumerate(features):
        try:
            props = feature.get("properties", {})
            # Robustly fetch pH value from multiple possible keys
            ph_raw = (
                props.get("ph")
                or props.get("PH")
                or props.get("ph_value")
                or props.get("ph1to1h2o_r")
                or props.get("ph1to1h2o")
                or props.get("ph_h2o")
                or props.get("soil_ph")
            )
            percent_aoi = props.get("Percent_of_AOI")
            
            # Handle missing data by including in notRated category
            if ph_raw is None:
                logger.debug(f"Feature {i} has no pH data, adding to notRated")
                ph_category = "notRated"
            else:
                try:
                    ph = float(ph_raw)
                    # Validate pH range (should be between 0-14)
                    if not (0 <= ph <= 14):
                        logger.warning(f"Feature {i} has invalid pH value: {ph}, adding to notRated")
                        ph_category = "notRated"
                    elif ph < 5.5:
                        ph_category = "highlyAcidic"
                    elif 5.5 <= ph < 6.5:
                        ph_category = "moderatelyAcidic"
                    elif 6.5 <= ph < 7.5:
                        ph_category = "neutral"
                    elif 7.5 <= ph < 8.5:
                        ph_category = "moderatelyAlkaline"
                    elif ph >= 8.5:
                        ph_category = "highlyAlkaline"
                    else:
                        ph_category = "notRated"
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has non-numeric pH value: {ph_raw}, adding to notRated")
                    ph_category = "notRated"
                    
            # Normalize percent value if it may come as string with % sign
            if isinstance(percent_aoi, str) and percent_aoi.endswith("%"):
                try:
                    percent_aoi = float(percent_aoi.strip().replace("%", ""))
                except Exception:
                    percent_aoi = None

            if percent_aoi is None:
                logger.debug(f"Feature {i} has missing percentage data for pH, using 0")
                percent_float = 0
            else:
                try:
                    percent_float = float(percent_aoi)
                    if percent_float <= 0:
                        logger.debug(f"Feature {i} has zero or negative percentage for pH, using 0")
                        percent_float = 0
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has invalid percentage value for pH: {percent_aoi}, using 0")
                    percent_float = 0
                    
            # Accumulate the percentage values for each pH category
            current_value = safe_float_conversion(ph_dist[ph_category])
            ph_dist[ph_category] = str(current_value + percent_float)
        except Exception as e:
            logger.warning(f"Error processing pH for feature {i}: {str(e)}")
            continue
            
    # Process hydric data
    hydric_dist = {
        "fullyHydric": "0.0",
        "predominantlyHydric": "0.0",
        "partiallyHydric": "0.0",
        "slightlyHydric": "0.0",
        "nonHydric": "0.0",
        "notRated": "0.0"
    }
    for i, feature in enumerate(features):
        try:
            props = feature.get("properties", {})
            hydric_rating_raw = props.get("hydric_value")
            percent_aoi = props.get("Percent_of_AOI")
            
            # Determine hydric category based on numeric percentage or descriptive string
            hydric_category = "notRated"
            if hydric_rating_raw is None or str(hydric_rating_raw).strip().lower() in {"n/a", "na", "-", ""}:
                hydric_category = "notRated"
            else:
                try:
                    # Try numeric percentage first (string like "45%" or number)
                    if isinstance(hydric_rating_raw, str) and hydric_rating_raw.endswith('%'):
                        hydric_pct = float(hydric_rating_raw.replace('%', '').strip())
                    else:
                        hydric_pct = float(hydric_rating_raw)
                    # Bucket by legend thresholds
                    if hydric_pct >= 99.5:
                        hydric_category = "fullyHydric"
                    elif 66 <= hydric_pct < 99.5:
                        hydric_category = "predominantlyHydric"
                    elif 33 <= hydric_pct < 66:
                        hydric_category = "partiallyHydric"
                    elif 1 <= hydric_pct < 33:
                        hydric_category = "slightlyHydric"
                    elif hydric_pct <= 0.5:
                        hydric_category = "nonHydric"
                    else:
                        hydric_category = "notRated"
                except (ValueError, TypeError):
                    # Fallback to textual classification
                    hydric_text = str(hydric_rating_raw).lower()
                    if "fully" in hydric_text:
                        hydric_category = "fullyHydric"
                    elif "predominantly" in hydric_text:
                        hydric_category = "predominantlyHydric"
                    elif "partially" in hydric_text or "partly" in hydric_text:
                        hydric_category = "partiallyHydric"
                    elif "slightly" in hydric_text:
                        hydric_category = "slightlyHydric"
                    elif "non" in hydric_text:
                        hydric_category = "nonHydric"
                    else:
                        hydric_category = "notRated"
                    
            # Normalize percent value if it may come as string with % sign
            if isinstance(percent_aoi, str) and percent_aoi.endswith("%"):
                try:
                    percent_aoi = float(percent_aoi.strip().replace("%", ""))
                except Exception:
                    percent_aoi = None

            if percent_aoi is None:
                logger.debug(f"Feature {i} has missing percentage data for hydric, using 0")
                percent_float = 0
            else:
                try:
                    percent_float = float(percent_aoi)
                    if percent_float <= 0:
                        logger.debug(f"Feature {i} has zero or negative percentage for hydric, using 0")
                        percent_float = 0
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has invalid percentage value for hydric: {percent_aoi}, using 0")
                    percent_float = 0
                    
            # Accumulate the percentage values for each hydric category
            current_value = safe_float_conversion(hydric_dist[hydric_category])
            hydric_dist[hydric_category] = str(current_value + percent_float)
        except Exception as e:
            logger.warning(f"Error processing hydric for feature {i}: {str(e)}")
            continue
            
    # Process k-factor data
    kfactor_dist = {
        "veryLowErodibility": "0.0",
        "lowErodibility": "0.0",
        "moderateErodibility": "0.0",
        "highErodibility": "0.0",
        "veryHighErodibility": "0.0",
        "notRated": "0.0"
    }
    for i, feature in enumerate(features):
        try:
            kfactor_raw = feature["properties"].get("kwfact")
            percent_aoi = feature["properties"].get("Percent_of_AOI")
            
            # Handle missing data by including in notRated category
            if kfactor_raw is None:
                logger.debug(f"Feature {i} has no K-factor data, adding to notRated")
                kfactor_category = "notRated"
            else:
                try:
                    kfactor = float(kfactor_raw)
                    # Validate K-factor range (should be between 0-1, typically 0.02-0.69)
                    if not (0 <= kfactor <= 1):
                        logger.warning(f"Feature {i} has invalid K-factor value: {kfactor}, adding to notRated")
                        kfactor_category = "notRated"
                    elif 0 <= kfactor < 0.15:
                        kfactor_category = "veryLowErodibility"
                    elif 0.15 <= kfactor < 0.25:
                        kfactor_category = "lowErodibility"
                    elif 0.25 <= kfactor < 0.35:
                        kfactor_category = "moderateErodibility"
                    elif 0.35 <= kfactor < 0.45:
                        kfactor_category = "highErodibility"
                    elif kfactor >= 0.45:
                        kfactor_category = "veryHighErodibility"
                    else:
                        kfactor_category = "notRated"
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has non-numeric K-factor value: {kfactor_raw}, adding to notRated")
                    kfactor_category = "notRated"
                    
            if percent_aoi is None:
                logger.debug(f"Feature {i} has missing percentage data for K-factor, using 0")
                percent_float = 0
            else:
                try:
                    percent_float = float(percent_aoi)
                    if percent_float <= 0:
                        logger.debug(f"Feature {i} has zero or negative percentage for K-factor, using 0")
                        percent_float = 0
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has invalid percentage value for K-factor: {percent_aoi}, using 0")
                    percent_float = 0
                    
            # Accumulate the percentage values for each K-factor category
            current_value = safe_float_conversion(kfactor_dist[kfactor_category])
            kfactor_dist[kfactor_category] = str(current_value + percent_float)
        except Exception as e:
            logger.warning(f"Error processing k-factor for feature {i}: {str(e)}")
            continue
            
    # Process flooding data
    flooding_dist = {
        "none": "0.0",
        "occasional": "0.0",
        "rare": "0.0",
        "frequent": "0.0",
        "veryFrequent": "0.0",
        "notRated": "0.0"
    }
    for i, feature in enumerate(features):
        try:
            flood_class_raw = feature["properties"].get("flood_class")
            percent_aoi = feature["properties"].get("Percent_of_AOI")
            
            # Handle missing data by including in notRated category
            if flood_class_raw is None:
                logger.debug(f"Feature {i} has missing flood class, adding to notRated")
                flood_category = "notRated"
            else:
                flood_class = flood_class_raw.lower()
                if flood_class in flooding_dist:
                    flood_category = flood_class
                else:
                    flood_category = "notRated"
                    
            if percent_aoi is None:
                logger.debug(f"Feature {i} has missing percentage data for flooding, using 0")
                percent_float = 0
            else:
                try:
                    percent_float = float(percent_aoi)
                    if percent_float <= 0:
                        logger.debug(f"Feature {i} has zero or negative percentage for flooding, using 0")
                        percent_float = 0
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has invalid percentage value for flooding: {percent_aoi}, using 0")
                    percent_float = 0
                    
            # Accumulate the percentage values for each flooding category
            current_value = safe_float_conversion(flooding_dist[flood_category])
            flooding_dist[flood_category] = str(current_value + percent_float)
        except Exception as e:
            logger.warning(f"Error processing flooding for feature {i}: {str(e)}")
            continue
            
    # Process hydrologic soil group (hydgrpdcd) data
    hydgrp_dist = {
        "A": "0.0",
        "B": "0.0",
        "C": "0.0",
        "D": "0.0",
        "A_D": "0.0",
        "B_D": "0.0",
        "C_D": "0.0",
        "notRated": "0.0"
    }
    for i, feature in enumerate(features):
        try:
            props = feature.get("properties", {})
            hydgrp_raw = props.get("hydgrpdcd") or props.get("HYDGRPDCD") or props.get("hydgrp")
            percent_aoi = props.get("Percent_of_AOI")

            # Normalize percent value if it may come as string with % sign
            if isinstance(percent_aoi, str) and percent_aoi.endswith("%"):
                try:
                    percent_aoi = float(percent_aoi.strip().replace("%", ""))
                except Exception:
                    percent_aoi = None

            if percent_aoi is None:
                logger.debug(f"Feature {i} has missing percentage data for hydrologic group, using 0")
                percent_float = 0
            else:
                try:
                    percent_float = float(percent_aoi)
                    if percent_float <= 0:
                        logger.debug(f"Feature {i} has zero or negative percentage for hydrologic group, using 0")
                        percent_float = 0
                except (ValueError, TypeError):
                    logger.warning(f"Feature {i} has invalid percentage value for hydrologic group: {percent_aoi}, using 0")
                    percent_float = 0

            # Determine category
            if hydgrp_raw is None or str(hydgrp_raw).strip() == "":
                hydgrp_key = "notRated"
            else:
                code = str(hydgrp_raw).strip().upper()
                code = code.replace("-", "/")
                if "/" in code:
                    parts = [p.strip() for p in code.split("/") if p.strip()]
                    if len(parts) == 2 and parts[1] == "D" and parts[0] in {"A", "B", "C"}:
                        hydgrp_key = f"{parts[0]}_D"
                    else:
                        hydgrp_key = "notRated"
                elif code in {"A", "B", "C", "D"}:
                    hydgrp_key = code
                else:
                    hydgrp_key = "notRated"

            current_value = safe_float_conversion(hydgrp_dist[hydgrp_key])
            hydgrp_dist[hydgrp_key] = str(current_value + percent_float)
        except Exception as e:
            logger.warning(f"Error processing hydrologic group for feature {i}: {str(e)}")
            continue
            
    # Round total area to 1 decimal to avoid float artifacts in UI
    total_area_rounded = round(total_area, 2)

    # Collect raw values from DB columns exactly as-is for requested sections
    water_table_values: List[Dict[str, Any]] = []
    bedrock_depth_values: List[Dict[str, Any]] = []
    farmland_classification_values: List[Dict[str, Any]] = []

    for i, feature in enumerate(features):
        try:
            props = feature.get("properties", {})
            acres_in_aoi = props.get("Acres_in_AOI")
            percent_of_aoi = props.get("Percent_of_AOI")

            # Water table depth (wtdepannmin)
            if "wtdepannmin" in props and props.get("wtdepannmin") is not None:
                water_table_values.append({
                    "value": props.get("wtdepannmin"),
                    "acres": acres_in_aoi,
                    "percent": percent_of_aoi
                })

            # Bedrock depth (brockdepmin)
            if "brockdepmin" in props and props.get("brockdepmin") is not None:
                bedrock_depth_values.append({
                    "value": props.get("brockdepmin"),
                    "acres": acres_in_aoi,
                    "percent": percent_of_aoi
                })

            # Farmland classification (farmlndcl)
            if "farmlndcl" in props and props.get("farmlndcl") is not None:
                farmland_classification_values.append({
                    "value": props.get("farmlndcl"),
                    "acres": acres_in_aoi,
                    "percent": percent_of_aoi
                })
        except Exception as e:
            logger.warning(f"Error collecting raw soil fields for feature {i}: {str(e)}")
            continue

    # Construct the final data structure
    result = {
        "soil-analysis": {
            "tabId": "soil-analysis",
            "totalArea": f"{total_area_rounded:.2f}",
            "dominantSoilTypes": soil_types[:3]  # Take top 3 soil types
        },
        "corrosivity": {
            "tabId": "corrosivity",
            "totalArea": f"{total_area_rounded:.2f}",
            "corrosivityDistribution": corrosivity_dist
        },
        "ph": {
            "tabId": "ph",
            "totalArea": f"{total_area_rounded:.2f}",
            "phDistribution": ph_dist
        },
        "hydric": {
            "tabId": "hydric",
            "totalArea": f"{total_area_rounded:.2f}",
            "hydricDistribution": hydric_dist
        },
        "kfactor": {
            "tabId": "kfactor",
            "totalArea": f"{total_area_rounded:.2f}",
            "kFactorDistribution": kfactor_dist
        },
        "flooding": {
            "tabId": "flooding",
            "totalArea": f"{total_area_rounded:.1f}",
            "floodingDistribution": flooding_dist
        },
        "hydrologic_group": {
            "tabId": "hydrologic_group",
            "totalArea": f"{total_area_rounded:.2f}",
            "hydrologicGroupDistribution": hydgrp_dist
        },
        # Sections requested, positioned after flooding (values pulled directly from DB columns)
        "water_table": {
            "tabId": "water_table",
            "totalArea": f"{total_area_rounded:.2f}",
            "values": water_table_values
        },
        "bedrock_depth": {
            "tabId": "bedrock_depth",
            "totalArea": f"{total_area_rounded:.2f}",
            "values": bedrock_depth_values
        },
        "farmland_classification": {
            "tabId": "farmland_classification",
            "totalArea": f"{total_area_rounded:.2f}",
            "values": farmland_classification_values
        }
    }
    
    logger.info(f"Successfully processed soil features. Total area: {total_area} acres")
    return result



@cached("soil_summary", ttl=3600)  # Cache for 1 hour; bumped key to invalidate old summaries
async def generate_soil_summary(soil_data: Dict[str, Any]) -> Tuple[Dict[str, Any], bool]:
    """
    Generate soil summary using intelligent analysis engine with caching.
    Returns tuple of (summary_data, used_fallback).
    """
    try:
        # Generate intelligent soil summary using our custom engine
        intelligent_summary = generate_intelligent_soil_summary(soil_data)
        
        # Prepare final response with intro summaries
        final = {}
        for key in soil_data:
            final[key] = {
                "intro_summary": intro_summaries.get(key, ""),
                "data_analysis": intelligent_summary[key]["data_analysis"],
            }

            # Add recommendations for all except soil analysis part
            if key in ["corrosivity", "ph", "hydric", "kfactor", "flooding", "hydrologic_group", "water_table", "bedrock_depth", "farmland_classification"]:
                final[key]["recommendations"] = intelligent_summary[key]["recommendations"]

        return final, False
        
    except Exception as e:
        logger.error(f"Error generating soil summary: {str(e)}")
        # Return empty summary with error flag
        return {}, True

@cached("soil_datav2", ttl=3600)  # Cache for 1 hour
def fetch_soil_data_from_db(geojson_str: str) -> Dict[str, Any]:
    """
    Fetch soil data from database with caching
    """
    # Use geometry repair to create safe GeoJSON for PostGIS
    from app.utils.geometry_repair import create_safe_geojson_for_postgis
    
    try:
        geojson_data = json.loads(geojson_str)
        safe_geojson = create_safe_geojson_for_postgis(geojson_data)
    except Exception as e:
        logger.warning(f"Failed to repair geometry, using original: {e}")
        safe_geojson = geojson_str

    soil_table = section_data_source_resolver.get_table_sync(
        "US",
        "soil_survey",
        "soil",
    )
    
    query = f"""
        WITH
        aoi_raw AS (
            SELECT ST_SetSRID(ST_GeomFromGeoJSON(:geojson), 4326) AS geom
        ),
        aoi_valid AS (
            -- Drop Z/M, make valid
            SELECT ST_MakeValid(ST_Force2D(geom)) AS geom FROM aoi_raw
        ),
        aoi_poly AS (
            -- Extract polygons and dissolve to avoid topology errors
            SELECT ST_UnaryUnion(ST_CollectionExtract(geom, 3)) AS geom FROM aoi_valid
        ),
        aoi AS (
            SELECT geom FROM aoi_poly
        ),
        aoi_area AS (
            SELECT ST_Area(ST_Transform(geom, 5070)) AS area_m2 FROM aoi
        )
        SELECT jsonb_build_object(
            'type', 'FeatureCollection',
            'features', jsonb_agg(
                jsonb_build_object(
                    'type', 'Feature',
                    'geometry', ST_AsGeoJSON(
                        ST_Force2D(
                            ST_ForcePolygonCCW(
                                ST_ReducePrecision(
                                    ST_Intersection(s.geometry, aoi.geom),
                                    0.000001
                                )
                            )
                        )
                    )::jsonb,
                    'properties', 
                        to_jsonb(s) - 'geometry'
                        || jsonb_build_object(
                            'Acres_in_AOI', ROUND((ST_Area(ST_Transform(ST_Intersection(s.geometry, aoi.geom), 5070)) / 4046.856422)::numeric, 2),
                            'Percent_of_AOI', ROUND((100 * ST_Area(ST_Transform(ST_Intersection(s.geometry, aoi.geom), 5070)) / aoi_area.area_m2)::numeric, 2)
                        )
                )
            ),
            'aoiTotalAcres', ROUND((MAX(aoi_area.area_m2) / 4046.856422)::numeric, 2)
        )
        FROM {soil_table} s, aoi, aoi_area
        WHERE ST_Intersects(s.geometry, aoi.geom)
    """
    
    try:
        with database_service.get_connection_with_retry() as session:
            result = session.execute(text(query), {"geojson": safe_geojson})
            db_result = result.scalar()
            if db_result is None:
                return None
            # Handle case where JSONB is already deserialized to dict by the driver
            if isinstance(db_result, dict):
                return db_result
            return json.loads(db_result)
    except DatabaseConnectionError as e:
        logger.error(f"Database connection error: {str(e)}")
        raise HTTPException(
            status_code=503,
            detail="Database is currently unavailable. Please try again in a few moments."
        )
    except Exception as e:
        logger.error(f"Database query error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

async def get_clipped_soil(request: SoilRequest):
    """
    Get clipped soil features and summary based on provided GeoJSON geometry.
    
    Args:
        request (SoilRequest): Request body containing GeoJSON and project_id
        
    Returns:
        Dict containing the clipped soil features and summary analysis
    """
    start_time = time.time()
    
    try:
        logger.info(f"Processing soil analysis request for project: {request.project_id}")
        
        # Extract geometries from GeoJSON
        try:
            # Get all features' geometries from the FeatureCollection
            if request.geojson.get("type") == "FeatureCollection" and request.geojson.get("features"):
                geometries = []
                for feature in request.geojson["features"]:
                    if feature.get("geometry"):
                        geom_type = feature["geometry"].get("type")
                        if geom_type not in ["Polygon", "MultiPolygon"]:
                            raise ValueError(f"Invalid geometry type: {geom_type}. Only Polygon and MultiPolygon are supported.")
                        geometries.append(feature["geometry"])
                if not geometries:
                    raise ValueError("No valid geometries found in FeatureCollection")
                
                # Create a GeometryCollection
                geometry_collection = {
                    "type": "GeometryCollection",
                    "geometries": geometries
                }
                
                # Create a clean GeoJSON with all geometries
                clean_geojson = json.dumps(geometry_collection)
                logger.info(f"Extracted geometries count: {len(geometries)}")
            else:
                raise ValueError("Invalid GeoJSON format: Expected FeatureCollection with at least one feature")
            
            # Fetch soil data from database using our service
            logger.info("Fetching soil data from database")
            result_data = fetch_soil_data_from_db(clean_geojson)
            
            # If no features were found, return empty response
            if not result_data:
                logger.info("No soil data found for the provided geometry")
                return {
                    "geojson": {
                        "type": "FeatureCollection",
                        "features": []
                    },
                    "summary": {},
                    "used_fallback": False
                }
            
            # Process soil features to generate summary data
            logger.info("Processing soil features for analysis")
            processed_data = process_soil_features(result_data.get("features", []))
            # Override total area in processed_data with DB-computed AOI total to match constraint map
            try:
                aoi_total_acres = result_data.get("aoiTotalAcres")
                if aoi_total_acres is not None:
                    for key in processed_data:
                        if isinstance(processed_data[key], dict):
                            processed_data[key]["totalArea"] = f"{float(aoi_total_acres):.2f}"
            except Exception:
                pass
            

            # Generate soil summary using intelligent analysis engine
            logger.info("Generating soil summary using intelligent analysis engine")
            summary_data, used_fallback = await generate_soil_summary(processed_data)
            
            # Calculate response time
            response_time = time.time() - start_time
            logger.info(f"Soil analysis completed in {response_time:.3f}s (engine: {'intelligent' if not used_fallback else 'fallback'})")
            
            # Return combined response
            return {
                "geojson": result_data,
                "summary": summary_data,
                "used_fallback": used_fallback,
                "response_time": f"{response_time:.3f}s"
            }
            
        except ValueError as e:
            logger.error(f"Invalid input data: {str(e)}")
            raise HTTPException(status_code=400, detail=str(e))
        except Exception as e:
            logger.error(f"Data processing error: {str(e)}")
            raise HTTPException(status_code=500, detail=f"Data processing error: {str(e)}")
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Unexpected error in soil analysis: {str(e)}")
        raise HTTPException(status_code=500, detail="Unexpected error occurred")

async def get_soil_cache_status():
    """
    Get cache status for soil analysis
    """
    try:
        return cache_service.get_stats()
    except Exception as e:
        logger.error(f"Error getting cache status: {str(e)}")
        raise HTTPException(status_code=500, detail="Error retrieving cache status")

async def clear_soil_cache():
    """
    Clear soil analysis cache
    """
    try:
        deleted_count = cache_service.clear_pattern("soil_*")
        return {"message": f"Cleared {deleted_count} soil analysis cache entries"}
    except Exception as e:
        logger.error(f"Error clearing cache: {str(e)}")
        raise HTTPException(status_code=500, detail="Error clearing cache")

