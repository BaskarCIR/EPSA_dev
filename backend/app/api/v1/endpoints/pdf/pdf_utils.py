"""
PDF Utilities

Standalone utility functions for PDF generation.
Extracted from reports.py to eliminate dependencies in modular processors.
"""

import io
import base64
import logging
from typing import Dict, List, Any
import matplotlib
matplotlib.use('Agg')  # Use non-interactive backend
import matplotlib.pyplot as plt
import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import squarify
import numpy as np
from matplotlib import colors as mcolors

# Handle both relative and absolute imports
try:
    from .pdf_constants import CATEGORY_COLOR_MAP, SECTION_ORDER
except ImportError:
    # Fallback for direct execution
    from pdf_constants import CATEGORY_COLOR_MAP, SECTION_ORDER

logger = logging.getLogger(__name__)

def decode_and_save_image(base64_string: str) -> io.BytesIO:
    """Convert base64 string to image bytes."""
    try:
        # Remove potential data URL prefix
        if "base64," in base64_string:
            base64_string = base64_string.split("base64,")[1]
        image_data = base64.b64decode(base64_string)
        return io.BytesIO(image_data)
    except Exception as e:
        logger.error(f"Error decoding image: {str(e)}")
        raise

def format_value(value: Any) -> str:
    """Format a value for display in the report."""
    if value is None or (isinstance(value, str) and value.upper() == 'N/A'):
        return 'N/A'
    if isinstance(value, (int, float)):
        # Handle -999999 as no data
        if value == -999999:
            return '-'
        return f"{value:.1f}"
    return str(value)

def hex_to_rgb(hex_color):
    """Convert hex color to RGB tuple."""
    try:
        # Remove the '#' if present
        hex_color = hex_color.lstrip('#')
        # Convert to RGB
        return tuple(int(hex_color[i:i+2], 16) for i in (0, 2, 4))
    except (ValueError, IndexError):
        # Return default gray if invalid hex
        return (128, 128, 128)

def generate_power_generation_treemap_plotly(data_dict: Dict[str, float], title: str) -> io.BytesIO:
    """
    Generate a power generation treemap chart using Plotly.
    DEPRECATED: This method requires Kaleido which needs a headless browser.
    Use generate_power_generation_treemap() instead for browser-free generation.
    
    Args:
        data_dict: Dictionary mapping power source to capacity values
        title: Chart title
        
    Returns:
        BytesIO buffer containing the chart image
    """
    try:
        # Try the new browser-free implementation first
        from .pdf_treemap_generator import generate_power_generation_treemap
        result = generate_power_generation_treemap(data_dict, title)
        if result:
            return result
        
        # Fallback to Plotly if available and new method fails
        logger.warning("Falling back to Plotly treemap generation (requires browser)")
        
        # Prepare data
        cts = pd.DataFrame([
            {"Power Source": tech, "Value": val}
            for tech, val in data_dict.items() if val > 0
        ])
        cts = cts.sort_values(by="Value", ascending=False).reset_index(drop=True)

        # Generate colors
        cts["Color"] = cts["Power Source"].map(CATEGORY_COLOR_MAP).fillna("#003f5c")

        # Create figure with legend (scatter) and treemap
        fig = make_subplots(
            rows=2, cols=1,
            row_heights=[0.25, 0.75],
            vertical_spacing=0.001,
            specs=[[{"type": "xy"}], [{"type": "domain"}]],
            subplot_titles=["Legends", ""]
        )

        # Legend as colored squares with labels - adjust positioning for gap below "Legends" title
        x_spacing = 0.15
        y_spacing = 0.15
        n_cols = 3
        for i, row in cts.iterrows():
            x = (i % n_cols) * x_spacing
            y = 0.7 - (i // n_cols) * y_spacing  # Start lower to create gap below "Legends" title
            fig.add_trace(go.Scatter(
                x=[x], y=[y],
                mode="markers+text",
                marker=dict(color=row["Color"], size=18, symbol="square"),
                text=[row["Power Source"]],
                textposition="middle right",
                textfont=dict(size=20, family="AvenirNext-Roman", color="black"),
                showlegend=False
            ), row=1, col=1)

        fig.update_xaxes(range=[-0.05, x_spacing * n_cols], row=1, col=1, showgrid=False, zeroline=False, visible=False)
        fig.update_yaxes(range=[0, 0.8], row=1, col=1, showgrid=False, zeroline=False, visible=False)  # Adjust range for new positioning

        # Treemap
        fig.add_trace(go.Treemap(
            labels=cts["Power Source"],
            values=cts["Value"],
            parents=[""] * len(cts),
            marker_colors=cts["Color"],
            textinfo="label+value+percent entry",
            textfont=dict(color="white", family="Arial Black", size=16)
        ), row=2, col=1)

        fig.update_layout(
            height=700,
            title=title,
            margin=dict(l=10, r=10, t=80, b=10),
            paper_bgcolor="white",
            plot_bgcolor="white"
        )
        
        # Update subplot title styling for "Legends" to match legend content size
        fig.update_annotations(font_size=20, font_family="AvenirNext-Roman", font_color="black")

        # Export as PNG to buffer
        buffer = io.BytesIO()
        fig.write_image(buffer, format="png", width=1200, height=800, scale=2)
        buffer.seek(0)
        return buffer
        
    except Exception as e:
        logger.error(f"Error generating treemap chart: {str(e)}")
        return None

def generate_power_generation_treemap(data_dict: Dict[str, float], title: str) -> io.BytesIO:
    """
    Generate a power generation treemap chart without browser dependencies.
    Uses matplotlib with squarify for reliable, browser-free generation.
    
    Args:
        data_dict: Dictionary mapping power source to capacity values
        title: Chart title
        
    Returns:
        BytesIO buffer containing the chart image
    """
    try:
        from .pdf_treemap_generator import generate_power_generation_treemap as gen_treemap
        return gen_treemap(data_dict, title)
    except ImportError:
        logger.warning("pdf_treemap_generator not found, falling back to Plotly")
        return generate_power_generation_treemap_plotly(data_dict, title)

def generate_sentiment_badge(sentiment: str, title: str = "Overall Sentiment") -> io.BytesIO:
    """
    Generate a circular sentiment badge using matplotlib.
    
    Args:
        sentiment: Sentiment value (Positive, Negative, Neutral, Unknown)
        title: Badge title (not used in current implementation)
        
    Returns:
        BytesIO buffer containing the badge image
    """
    try:
        import matplotlib.pyplot as plt
        import matplotlib.patches as patches
        
        # Create figure for sentiment badge
        fig, ax = plt.subplots(1, 1, figsize=(4, 4))
        ax.set_xlim(-1, 1)
        ax.set_ylim(-1, 1)
        ax.set_aspect('equal')
        ax.axis('off')
        
        # Set color based on sentiment (EXACT same as reports.py)
        if sentiment == "Positive":
            color = '#16a34a'  # Green
        elif sentiment == "Neutral":
            color = '#eab308'  # Yellow
        elif sentiment == "Negative":
            color = '#dc2626'  # Red
        else:
            color = '#6b7280'  # Gray
        
        # Draw circle
        circle = patches.Circle((0, 0), 0.8, facecolor=color, edgecolor='none')
        ax.add_patch(circle)
        
        # Add text
        ax.text(0, 0, sentiment, ha='center', va='center', 
               fontsize=16, fontweight='bold', color='white')
        
        # Save to buffer
        buffer = io.BytesIO()
        plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight', 
                   facecolor='white', edgecolor='none', transparent=False)
        buffer.seek(0)
        plt.close(fig)
        
        return buffer
        
    except Exception as e:
        logger.error(f"Error generating sentiment badge: {str(e)}")
        return None

def generate_solar_ghi_chart(monthly_ghi: List[float], title: str) -> io.BytesIO:
    """
    Generate a solar GHI (Global Horizontal Irradiance) chart.
    
    Args:
        monthly_ghi: List of 12 monthly GHI values
        title: Chart title
        
    Returns:
        BytesIO buffer containing the chart image
    """
    try:
        months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
        
        fig, ax = plt.subplots(figsize=(10, 6))
        ax.plot(months, monthly_ghi, marker='o', linewidth=2, markersize=6, color='#FF6B35')
        ax.set_title(title, fontsize=14, fontweight='bold')
        ax.set_xlabel('Month', fontsize=12)
        ax.set_ylabel('GHI (kWh/m²)', fontsize=12)
        ax.grid(True, alpha=0.3)
        ax.set_ylim(bottom=0)
        
        plt.tight_layout()
        
        # Save to buffer
        buffer = io.BytesIO()
        plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight')
        buffer.seek(0)
        plt.close()
        
        return buffer
        
    except Exception as e:
        logger.error(f"Error generating solar GHI chart: {str(e)}")
        plt.close()
        return None

def generate_bar_chart(data_dict: Dict[str, float], title: str) -> io.BytesIO:
    """
    Generate a horizontal bar chart.
    
    Args:
        data_dict: Dictionary mapping labels to values
        title: Chart title
        
    Returns:
        BytesIO buffer containing the chart image
    """
    try:
        # Sort data by value (descending)
        sorted_items = sorted(data_dict.items(), key=lambda x: x[1], reverse=True)
        labels, values = zip(*sorted_items)
        
        fig, ax = plt.subplots(figsize=(10, 6))
        bars = ax.barh(labels, values, color='#29ABE2')
        ax.set_title(title, fontsize=14, fontweight='bold')
        ax.set_xlabel('Capacity (MW)', fontsize=12)
        
        # Add value labels on bars
        for bar, value in zip(bars, values):
            width = bar.get_width()
            ax.text(width, bar.get_y() + bar.get_height()/2, 
                   f'{value:.1f}', ha='left', va='center', fontsize=10)
        
        plt.tight_layout()
        
        # Save to buffer
        buffer = io.BytesIO()
        plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight')
        buffer.seek(0)
        plt.close()
        
        return buffer
        
    except Exception as e:
        logger.error(f"Error generating bar chart: {str(e)}")
        plt.close()
        return None

def generate_wind_rose_chart(directions: List[str], speeds: List[float], title: str) -> io.BytesIO:
    """Generate a wind rose diagram showing monthly wind direction and speed with proper layout."""
    plt.style.use('seaborn-v0_8-whitegrid')
    
    # Enhanced figure size with better aspect ratio for PDF
    fig, ax = plt.subplots(figsize=(8, 8), subplot_kw=dict(projection='polar'))
    
    # Direction mappings
    direction_to_angle = {
        'N': 0, 'NNE': 22.5, 'NE': 45, 'ENE': 67.5,
        'E': 90, 'ESE': 112.5, 'SE': 135, 'SSE': 157.5,
        'S': 180, 'SSW': 202.5, 'SW': 225, 'WSW': 247.5,
        'W': 270, 'WNW': 292.5, 'NW': 315, 'NNW': 337.5
    }
    
    # Month names and seasonal colors
    months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    seasonal_colors = [
        '#3b82f6', '#3b82f6', '#10b981', '#10b981', '#10b981',  # Winter, Winter, Spring, Spring, Spring
        '#f59e0b', '#f59e0b', '#f59e0b', '#ef4444', '#ef4444', '#ef4444', '#3b82f6'  # Summer, Summer, Summer, Fall, Fall, Fall, Winter
    ]
    
    # Calculate proper scaling with safety checks
    if speeds and len(speeds) > 0:
        max_speed = max([s for s in speeds if s is not None and s > 0])
        min_speed = min([s for s in speeds if s is not None and s > 0])
        # Use a standardized scale that accommodates the data with proper margins
        scale_max = max(25, max_speed * 1.2)  # Minimum 25 mph scale with 20% margin
    else:
        max_speed = 20
        scale_max = 25
    
    # Plot each month's wind data with enhanced visibility
    plotted_months = []
    for i, (direction, speed) in enumerate(zip(directions, speeds)):
        if direction in direction_to_angle and speed is not None and speed > 0:
            angle = np.radians(direction_to_angle[direction])
            scatter = ax.scatter(angle, speed, c=seasonal_colors[i], s=140, alpha=0.9, 
                      edgecolors='white', linewidth=2, zorder=5)
            plotted_months.append(months[i])
    
    # Customize the polar chart with enhanced layout
    ax.set_theta_zero_location('N')
    ax.set_theta_direction(-1)
    ax.set_title(title, pad=40, fontsize=16, fontweight='bold')
    
    # Set consistent scale with proper margins
    ax.set_ylim(0, scale_max)
    
    # Speed rings will be handled by rgrids below to prevent overlap and maintain clean layout
    
    # Compass directions will be handled by the built-in thetagrids below to prevent overlap
    compass_directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
    compass_angles = [0, 45, 90, 135, 180, 225, 270, 315]
    
    # Enhanced legend with better positioning
    from matplotlib.patches import Patch
    legend_elements = [
        Patch(facecolor='#3b82f6', label='Winter (Dec-Feb)', edgecolor='white'),
        Patch(facecolor='#10b981', label='Spring (Mar-May)', edgecolor='white'),
        Patch(facecolor='#f59e0b', label='Summer (Jun-Aug)', edgecolor='white'),
        Patch(facecolor='#ef4444', label='Fall (Sep-Nov)', edgecolor='white')
    ]
    
    # Position legend outside the polar plot area but within figure bounds
    legend = ax.legend(handles=legend_elements, loc='center', 
                      bbox_to_anchor=(1.3, 0.5), frameon=True, 
                      fancybox=True, shadow=True, fontsize=11)
    legend.get_frame().set_facecolor('white')
    legend.get_frame().set_alpha(0.9)
    
    # Add grid customization for better visibility with proper compass positioning
    ax.grid(True, alpha=0.3)
    
    # Set compass directions using built-in thetagrids to prevent overlap
    ax.set_thetagrids(compass_angles, compass_directions, fontsize=13, fontweight='bold')
    
    # Customize radial grid lines (speed rings) dynamically based on scale
    if scale_max <= 30:
        speed_rings = [5, 10, 15, 20, 25]
    else:
        speed_rings = [10, 20, 30, 40]
    
    # Filter rings to fit within scale and add labels with units
    valid_rings = [ring for ring in speed_rings if ring <= scale_max * 0.9]
    ring_labels = [f'{ring} mph' for ring in valid_rings]
    
    ax.set_rgrids(valid_rings, labels=ring_labels, angle=45, fontsize=10, 
                  alpha=0.8, fontweight='normal')
    
    # Enhanced layout management for proper spacing - more generous margins
    plt.subplots_adjust(left=0.15, right=0.8, top=0.85, bottom=0.15)
    
    # Save with optimal settings to prevent compression
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight', 
                facecolor='white', edgecolor='none', pad_inches=0.3)
    buffer.seek(0)
    plt.close(fig)  # Explicitly close figure to prevent memory issues
    
    return buffer
        

def generate_temperature_chart(avg_temps: List[float], min_temps: List[float], max_temps: List[float], title: str) -> io.BytesIO:
    """Generate a temperature range chart."""
    plt.style.use('seaborn-v0_8-whitegrid')
    
    months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    
    fig, ax = plt.subplots(figsize=(10, 5))
    
    # Calculate dynamic range
    all_temps = min_temps + max_temps
    temp_min = min(all_temps) - 10
    temp_max = max(all_temps) + 10
    temp_range = temp_max - temp_min
    
    # Create temperature range bars
    x_pos = np.arange(len(months))
    range_heights = [max_t - min_t for max_t, min_t in zip(max_temps, min_temps)]
    
    # Plot temperature ranges as bars
    bars = ax.bar(x_pos, range_heights, bottom=min_temps, alpha=0.6, 
                  color='lightblue', edgecolor='blue', linewidth=1, label='Temperature Range')
    
    # Plot average temperature line
    ax.plot(x_pos, avg_temps, 'ro-', linewidth=2, markersize=6, label='Average Temperature')
    
    # Customize chart
    ax.set_xlabel('Month', fontsize=12, fontweight='bold')
    ax.set_ylabel('Temperature (°F)', fontsize=12, fontweight='bold')
    ax.set_title(title, fontsize=14, fontweight='bold', pad=20)
    ax.set_xticks(x_pos)
    ax.set_xticklabels(months)
    ax.grid(True, alpha=0.3)
    ax.legend()
    
    # Set y-axis limits
    ax.set_ylim(temp_min, temp_max)
    
    plt.tight_layout()
    
    # Save to buffer
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight')
    buffer.seek(0)
    plt.close()
    
    return buffer

def generate_precipitation_chart(rainfall: List[float], rainy_days: List[int], title: str) -> io.BytesIO:
    """Generate a precipitation chart with rainfall amounts and rainy days."""
    plt.style.use('seaborn-v0_8-whitegrid')
    
    months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    
    fig, ax1 = plt.subplots(figsize=(10, 5))
    
    # Create second y-axis
    ax2 = ax1.twinx()
    
    x_pos = np.arange(len(months))
    
    # Plot rainfall as bars
    bars = ax1.bar(x_pos, rainfall, alpha=0.7, color='lightblue', 
                   edgecolor='blue', linewidth=1, label='Rainfall (inches)')
    
    # Plot rainy days as line
    line = ax2.plot(x_pos, rainy_days, 'o-', linewidth=2, markersize=6, 
                    color='orange', label='Rainy Days')
    
    # Customize chart
    ax1.set_xlabel('Month', fontsize=12, fontweight='bold')
    ax1.set_ylabel('Rainfall (inches)', fontsize=12, fontweight='bold', color='blue')
    ax2.set_ylabel('Number of Rainy Days', fontsize=12, fontweight='bold', color='orange')
    ax1.set_title(title, fontsize=14, fontweight='bold', pad=20)
    
    ax1.set_xticks(x_pos)
    ax1.set_xticklabels(months)
    ax1.grid(True, alpha=0.3)
    
    # Color the y-axis labels
    ax1.tick_params(axis='y', labelcolor='blue')
    ax2.tick_params(axis='y', labelcolor='orange')
    
    # Create combined legend
    lines1, labels1 = ax1.get_legend_handles_labels()
    lines2, labels2 = ax2.get_legend_handles_labels()
    ax1.legend(lines1 + lines2, labels1 + labels2, loc='upper left')
    
    plt.tight_layout()
    
    # Save to buffer
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight')
    buffer.seek(0)
    plt.close()
    
    return buffer

def generate_energy_production_chart(monthly_production: List[Dict[str, Any]], title: str) -> io.BytesIO:
    """Generate monthly energy production bar chart."""
    plt.style.use('seaborn-v0_8-whitegrid')
    
    # Extract data
    months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    energy_mwh = [month['ac_energy_kwh'] / 1000 for month in monthly_production]  # Convert to MWh
    
    # Create figure
    fig, ax = plt.subplots(figsize=(12, 8), facecolor='white')
    ax.set_facecolor('white')
    
    # Create bar chart with custom color
    bars = ax.bar(months, energy_mwh, color='#0F9ED5', alpha=0.9, width=0.7)
    
    # Add value labels on bars
    for bar, value in zip(bars, energy_mwh):
        height = bar.get_height()
        ax.text(bar.get_x() + bar.get_width()/2., height + max(energy_mwh) * 0.01,
                f'{value:.0f}', ha='center', va='bottom',
                fontweight='bold', fontsize=11, color='black')
    
    # Customize chart
    ax.set_title(title, fontsize=16, fontweight='bold', color='black', pad=20)
    ax.set_ylabel('Energy Production (MWh)', fontsize=12, fontweight='bold', color='black')
    ax.set_xlabel('Month', fontsize=12, fontweight='bold', color='black')
    
    # Customize grid and spines
    ax.grid(axis='y', alpha=0.3, linewidth=0.8, color='#cccccc')
    ax.spines['top'].set_visible(False)
    ax.spines['right'].set_visible(False)
    ax.spines['left'].set_linewidth(0.8)
    ax.spines['bottom'].set_linewidth(0.8)
    
    # Set y-axis to start from 0
    ax.set_ylim(0, max(energy_mwh) * 1.1)
    
    # Tight layout
    plt.tight_layout(pad=2.0)
    
    # Save
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight',
                facecolor='white', edgecolor='none', pad_inches=0.2)
    buffer.seek(0)
    plt.close(fig)
    
    return buffer

def generate_clear_days_chart(clear_days: List[int], title: str) -> io.BytesIO:
    """Generate a clear days chart."""
    plt.style.use('seaborn-v0_8-whitegrid')
    
    months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    
    fig, ax = plt.subplots(figsize=(10, 5))
    
    x_pos = np.arange(len(months))
    
    # Plot clear days as bars
    bars = ax.bar(x_pos, clear_days, alpha=0.7, color='gold', 
                  edgecolor='orange', linewidth=1, label='Clear Sunny Days')
    
    # Add value labels on bars
    for i, v in enumerate(clear_days):
        ax.text(i, v + 0.5, str(v), ha='center', va='bottom', fontweight='bold')
    
    # Customize chart
    ax.set_xlabel('Month', fontsize=12, fontweight='bold')
    ax.set_ylabel('Number of Clear Days', fontsize=12, fontweight='bold')
    ax.set_title(title, fontsize=14, fontweight='bold', pad=20)
    ax.set_xticks(x_pos)
    ax.set_xticklabels(months)
    ax.grid(True, alpha=0.3)
    ax.legend()
    
    # Set y-axis to start from 0
    ax.set_ylim(0, max(clear_days) * 1.1 if clear_days else 31)
    
    plt.tight_layout()
    
    # Save to buffer
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight')
    buffer.seek(0)
    plt.close()
    
    return buffer

def sort_sections_by_frontend_order(sections) -> List:
    """Sort sections according to the frontend display order."""
    # Create a mapping of section names to their order index
    order_map = {section_name: index for index, section_name in enumerate(SECTION_ORDER)}
    
    # Sort sections based on the defined order
    # Sections not in the order list will appear at the end
    def get_sort_key(section):
        return order_map.get(section.sectionName, len(SECTION_ORDER))
    
    return sorted(sections, key=get_sort_key) 