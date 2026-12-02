"""
PDF Treemap Generator - Browser-independent implementation using matplotlib + squarify

This module provides a robust, browser-free treemap chart generation solution
that replaces the Plotly/Kaleido implementation which requires a headless browser.
"""

import io
import os
import logging
from typing import Dict, Optional
import numpy as np
import matplotlib
matplotlib.use('Agg')  # Use non-interactive backend
import matplotlib.pyplot as plt
import matplotlib.patches as patches
from matplotlib import font_manager
import squarify
import pandas as pd

# Handle both relative and absolute imports
try:
    from .pdf_constants import CATEGORY_COLOR_MAP
except ImportError:
    from pdf_constants import CATEGORY_COLOR_MAP

logger = logging.getLogger(__name__)

# Font configuration
FONT_DIR = os.path.join('app', 'static', 'fonts')
AVENIR_REGULAR = os.path.join(FONT_DIR, 'AvenirNextLTPro-Regular.ttf')
AVENIR_BOLD = os.path.join(FONT_DIR, 'AvenirNextLTPro-Bold.ttf')

def register_matplotlib_fonts():
    """Register Avenir fonts with matplotlib for consistent styling."""
    fonts_registered = False
    try:
        if os.path.exists(AVENIR_REGULAR):
            font_manager.fontManager.addfont(AVENIR_REGULAR)
            logger.info("Registered AvenirNext-Regular with matplotlib")
            fonts_registered = True
        if os.path.exists(AVENIR_BOLD):
            font_manager.fontManager.addfont(AVENIR_BOLD)
            logger.info("Registered AvenirNext-Bold with matplotlib")
            fonts_registered = True
        return fonts_registered
    except Exception as e:
        logger.warning(f"Could not register Avenir fonts: {e}. Using fallback fonts.")
        return False

def generate_power_generation_treemap(data_dict: Dict[str, float], title: str) -> Optional[io.BytesIO]:
    """
    Generate a power generation treemap chart using matplotlib with squarify.
    
    This is a browser-free implementation that replaces the Plotly/Kaleido version,
    providing consistent fonts, better performance, and no browser dependencies.
    
    Args:
        data_dict: Dictionary mapping power source to capacity values (MW)
        title: Chart title
        
    Returns:
        BytesIO buffer containing the chart image as PNG, or None if generation fails
        
    Example:
        >>> power_data = {
        ...     "Solar Photovoltaic": 500.0,
        ...     "Natural Gas": 300.0,
        ...     "Wind": 200.0
        ... }
        >>> buffer = generate_power_generation_treemap(power_data, "Power Generation Mix")
    """
    try:
        # Register custom fonts
        fonts_registered = register_matplotlib_fonts()
        font_family = 'Avenir Next LT Pro' if fonts_registered else 'sans-serif'
        
        # Filter out zero or negative values and sort by value
        filtered_data = {k: v for k, v in data_dict.items() if v > 0}
        if not filtered_data:
            logger.warning("No positive values in data_dict, cannot generate treemap")
            return None
            
        sorted_items = sorted(filtered_data.items(), key=lambda x: x[1], reverse=True)
        total_value = sum(filtered_data.values())
        
        # Prepare data for treemap
        labels_full = []
        labels_short = []
        labels_minimal = []
        values = []
        colors = []
        
        for tech, val in sorted_items:
            percentage = (val / total_value) * 100
            
            # Full label for large rectangles
            full_label = f"{tech}\n{val:.1f} MW\n({percentage:.1f}%)"
            
            # Short label for medium rectangles (abbreviated tech name)
            tech_short = tech[:20] + "..." if len(tech) > 20 else tech
            short_label = f"{tech_short}\n{val:.0f} MW"
            
            # Minimal label for small rectangles (just abbreviated tech name)
            tech_minimal = tech[:15] + "..." if len(tech) > 15 else tech
            minimal_label = tech_minimal
            
            labels_full.append(full_label)
            labels_short.append(short_label)
            labels_minimal.append(minimal_label)
            values.append(val)
            colors.append(CATEGORY_COLOR_MAP.get(tech, '#003f5c'))
        
        # Create figure with subplots for legend and treemap
        fig = plt.figure(figsize=(12, 8), facecolor='white')
        
        # Legend subplot (top 25% of figure)
        ax_legend = plt.subplot2grid((4, 1), (0, 0), rowspan=1)
        ax_legend.axis('off')
        
        # Create legend entries (limit to 12 items for space)
        legend_items = sorted_items[:12]
        
        # Draw legend as colored squares with text
        n_cols = 3
        n_rows = (len(legend_items) + n_cols - 1) // n_cols
        
        for i, (tech, _) in enumerate(legend_items):
            row = i // n_cols
            col = i % n_cols
            x = 0.05 + col * 0.32
            y = 0.8 - row * 0.25
            
            color = CATEGORY_COLOR_MAP.get(tech, '#003f5c')
            
            # Draw colored square
            rect = patches.Rectangle(
                (x, y), 0.025, 0.15,
                facecolor=color, 
                edgecolor='black', 
                linewidth=0.5
            )
            ax_legend.add_patch(rect)
            
            # Add text label (truncate if too long)
            display_label = tech if len(tech) <= 30 else tech[:27] + '...'
            ax_legend.text(
                x + 0.035, y + 0.075, display_label,
                fontsize=14,
                family=font_family,
                va='center'
            )
        
        ax_legend.set_xlim(0, 1)
        ax_legend.set_ylim(0, 1)
        ax_legend.set_title(
            "Legend", 
            fontsize=18, 
            fontweight='bold',
            family=font_family,
            pad=10
        )
        
        # Treemap subplot (bottom 75% of figure)
        ax_treemap = plt.subplot2grid((4, 1), (1, 0), rowspan=3)
        
        # Generate treemap rectangles using squarify
        normed = squarify.normalize_sizes(values, 100, 100)
        rects = squarify.squarify(normed, x=0, y=0, dx=100, dy=100)
        
        # Draw rectangles
        for i, (rect, color) in enumerate(zip(rects, colors)):
            # Draw the rectangle
            ax_treemap.add_patch(
                patches.Rectangle(
                    (rect['x'], rect['y']), 
                    rect['dx'], 
                    rect['dy'],
                    facecolor=color, 
                    edgecolor='white', 
                    linewidth=2
                )
            )
            
            # Calculate text position (center of rectangle)
            cx = rect['x'] + rect['dx'] / 2
            cy = rect['y'] + rect['dy'] / 2
            
            # Dynamically adjust font size based on rectangle area
            area = rect['dx'] * rect['dy']
            
            # Calculate font size based on rectangle dimensions
            min_dimension = min(rect['dx'], rect['dy'])
            
            if area > 800:  # Very large rectangles
                fontsize = 11
            elif area > 400:  # Large rectangles
                fontsize = 9
            elif area > 200:  # Medium rectangles
                fontsize = 7
            elif area > 100:  # Small rectangles
                fontsize = 6
            elif area > 50:   # Very small rectangles
                fontsize = 5
            elif area > 25:   # Tiny rectangles - minimal text
                fontsize = 4
            else:  # Ultra-small rectangles - skip text
                continue
            
            # Further reduce font size if rectangle is too narrow/short for text
            if min_dimension < 15:  # Very narrow or short rectangles
                fontsize = max(4, fontsize - 2)
            elif min_dimension < 25:  # Moderately narrow rectangles
                fontsize = max(5, fontsize - 1)
            
            # Select appropriate label based on rectangle size
            if area > 400:  # Large rectangles - full label
                label = labels_full[i]
            elif area > 100:  # Medium rectangles - short label
                label = labels_short[i]
            else:  # Small rectangles - minimal label
                label = labels_minimal[i]
            
            # Add text label
            ax_treemap.text(
                cx, cy, label,
                ha='center',
                va='center',
                fontsize=fontsize,
                family=font_family,
                weight='bold',
                color='white',
                wrap=True
            )
        
        # Configure treemap axes
        ax_treemap.set_xlim(0, 100)
        ax_treemap.set_ylim(0, 100)
        ax_treemap.axis('off')
        
        # Set main title
        if title:
            fig.suptitle(
                title,
                fontsize=14,
                fontweight='bold',
                family=font_family,
                y=0.98
            )
        
        # Adjust layout to prevent overlap
        plt.tight_layout(rect=[0, 0, 1, 0.96])
        
        # Save to buffer
        buffer = io.BytesIO()
        plt.savefig(
            buffer,
            format='png',
            dpi=300,
            bbox_inches='tight',
            facecolor='white',
            edgecolor='none'
        )
        buffer.seek(0)
        plt.close(fig)
        
        logger.info(f"Successfully generated treemap chart with {len(filtered_data)} power sources")
        return buffer
        
    except Exception as e:
        logger.error(f"Error generating treemap chart: {str(e)}", exc_info=True)
        plt.close('all')  # Ensure all figures are closed on error
        return None

# Backward compatibility alias
generate_power_generation_treemap_no_browser = generate_power_generation_treemap