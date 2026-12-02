import React, { useState, useEffect } from 'react';
import Joyride, { Step, CallBackProps } from 'react-joyride';
import { Button } from '@/components/ui/button';
import { HelpCircle } from 'lucide-react';

interface MapTourProps {
  isFirstTime?: boolean;
  onComplete?: () => void;
  onReset?: () => void;
}

const MapTour: React.FC<MapTourProps> = ({ isFirstTime = false, onComplete }) => {
  const [run, setRun] = useState(isFirstTime);

  // Update run state when isFirstTime changes
  useEffect(() => {
    setRun(isFirstTime);
  }, [isFirstTime]);

  const steps: Step[] = [
    {
      target: 'body',
      content: (
        <div className="space-y-2">
          <h3 className="font-semibold text-lg">Welcome to EPSA !</h3>
          <p className="text-sm">
          This short tour will help you get familiar with the platform.
          You’ll learn how to explore locations, start projects, and make confident decisions with ease.
          </p>
        </div>
      ),
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '.map-top-bar',
      content: (
        <div className="space-y-2 text-left">
          <h3 className="font-semibold">Top Bar Overview</h3>
          <p className="text-sm">Use the top bar to search locations, view project details, and access key actions like generating reports or restarting this tour.
          </p>
        </div>
      ),
      placement: 'bottom',
    },
    {
      target: '.new-project-card',
      content: (
        <div className="space-y-2 text-left">
          <h3 className="font-semibold">Start a New Project</h3>
          <p className="text-sm">Pick how you'd like to define your project area:
            <ul className="text-sm space-y-1 mt-2">
              <li><strong> Upload Boundary - </strong>Import your own KML or KMZ file</li>
              <li><strong>Parcel Search -</strong> Find and select specific parcels</li>
              <li><strong>Draw Area -</strong> Manually draw your project boundary</li>
            </ul>
          </p>
        </div>
      ),
      placement: 'right',
    },
    {
      target: '.quick-toolbar',
      content: (
        <div className="space-y-2 text-left">
          <h3 className="font-semibold">Quick Tools</h3>
          <p className="text-sm">Use these tools to work with the map:
          </p>
          <ul className="text-sm space-y-1 mt-2">
            <li><strong>Select - </strong>  Click to choose features</li>
            <li><strong>Upload - </strong>  Add your own boundary files</li>
            <li><strong>Measure - </strong>  Check distances and areas</li>
            <li><strong>Draw - </strong> Mark project areas or exclusion zones</li>
          </ul>
        </div>
      ),
      placement: 'top',
    },
    {
      target: '.layer-panel-button',
      content: (
        <div className="space-y-2 text-left">
          <h3 className="font-semibold">Layers Panel</h3>
          <p className="text-sm">Use the Layers Panel to customize your map view.
          </p>
          <ul className="text-sm space-y-1 mt-2">
            <li> <strong>Map Layers - </strong> Turn on data layers like parcels, wetlands, flood zones, and more</li>
            <li> <strong>My Layers - </strong> View and manage the boundaries or files you've uploaded</li>
            <li> Adjust layer visibility and opacity to focus on what matters most.</li>
          </ul>
        </div>
      ),
      placement: 'left',
    },
    {
      target: '.bookmark-button',
      content: (
        <div className="space-y-2 text-left">
          <h3 className="font-semibold">Bookmarks</h3>
          <p className="text-sm">Save and manage your favorite map locations for quick access anytime.<br/>
          Helpful for comparing sites or revisiting key areas.
          </p>
        </div>
      ),
      placement: 'left',
    },
    {
      target: '.basemap-control',
      content: (
        <div className="space-y-2 text-left">
          <h3 className="font-semibold">Map Styles</h3>
          <p className="text-sm">Choose how the map looks based on your preference:
          </p>
          <ul className="text-sm space-y-1 mt-2">
            <li><strong>Satellite - </strong> High-resolution aerial imagery</li>
            <li><strong>Streets - </strong> Detailed street-level view</li>
            <li><strong>Light/Dark - </strong> Switch between visual themes</li>
          </ul>
        </div>
      ),
      placement: 'top',
    },
    {
      target: 'body',
      content: (
        <div className="space-y-2">
          <h3 className="font-semibold text-lg">You're All Set!</h3>
          <p className="text-sm">You're ready to get started. Create a project by uploading or drawing your project area. You can revisit this tour anytime using the help button.
          </p>
          <p className="text-sm mt-2">
            <strong>Pro Tip:</strong>Use the Layers Panel to explore constraints, infrastructure, and more.
          </p>
        </div>
      ),
      placement: 'center',
    },
  ];

  const handleCallback = (data: CallBackProps) => {
    const { status } = data;

    if (status === 'finished' || status === 'skipped') {
      setRun(false);
      onComplete?.();
    }
  };

  const handleStartTour = () => {
    setRun(true);
  };

  return (
    <>
      {/* Help Button */}
      <div className="pointer-events-auto">
        <Button
          onClick={handleStartTour}
          variant="outline"
          data-testid="map-tour-button"
        >
          <HelpCircle className="w-4 h-4 mr-2" />
          Map Tour
        </Button>
      </div>

      {/* Joyride Tour */}
      <Joyride
        steps={steps}
        run={run}
        continuous
        showProgress
        showSkipButton
        callback={handleCallback}
        styles={{
          options: {
            primaryColor: '#2DA9DE',
            zIndex: 10000,
          },
          tooltip: {
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            borderRadius: '8px',
            color: 'white',
            fontSize: '14px',
            maxWidth: '350px',
          },
          tooltipTitle: {
            color: 'white',
            fontSize: '16px',
            fontWeight: 'bold',
          },
          tooltipContent: {
            color: 'white',
            fontSize: '14px',
          },
          buttonNext: {
            backgroundColor: '#2DA9DE',
            borderRadius: '6px',
            fontSize: '14px',
            fontWeight: '500',
          },
          buttonBack: {
            color: '#2DA9DE',
            fontSize: '14px',
            fontWeight: '500',
          },
          buttonSkip: {
            color: '#6b7280',
            fontSize: '14px',
          },
          buttonClose: {
            color: '#6b7280',
          },
        }}
        locale={{
          back: 'Back',
          close: 'Close',
          last: 'Finish',
          next: 'Next',
          skip: 'Skip',
        }}
      />
    </>
  );
};

export default MapTour; 