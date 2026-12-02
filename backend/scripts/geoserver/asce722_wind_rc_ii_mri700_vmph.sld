<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0"
  xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>ASCE722_Wind_RC_II_MRI700_Vmph</Name>
    <UserStyle>
      <Title>ASCE 7-22 Basic Wind Speed - Risk Category II (MRI 700 yr, mph)</Title>
      <Abstract>3-second gust at 33 ft, Exposure C, Risk Category II (7% exceedance in 50 yr, MRI 700 yr), ASCE 7-22 Fig. 26.5-1B. Class breaks are the official contour values published in the ASCE Hazard Tool wind contour layer for MRI 700 yr. Source raster is F32 mph, EPSG:3857, ~1 km.</Abstract>
      <FeatureTypeStyle>
        <Rule>
          <RasterSymbolizer>
            <Opacity>0.8</Opacity>
            <ChannelSelection>
              <GrayChannel>
                <SourceChannelName>1</SourceChannelName>
              </GrayChannel>
            </ChannelSelection>
            <ColorMap type="intervals">
              <ColorMapEntry color="#000000" quantity="0" label="" opacity="0.0"/>
              <ColorMapEntry color="#FFFFCC" quantity="95" label="90 &#8211; 95 mph" opacity="1.0"/>
              <ColorMapEntry color="#FFF5B3" quantity="100" label="95 &#8211; 100 mph" opacity="1.0"/>
              <ColorMapEntry color="#FFEA9B" quantity="105" label="100 &#8211; 105 mph" opacity="1.0"/>
              <ColorMapEntry color="#FEDF83" quantity="110" label="105 &#8211; 110 mph" opacity="1.0"/>
              <ColorMapEntry color="#FECF6C" quantity="115" label="110 &#8211; 115 mph" opacity="1.0"/>
              <ColorMapEntry color="#FEB954" quantity="120" label="115 &#8211; 120 mph" opacity="1.0"/>
              <ColorMapEntry color="#FEA446" quantity="125" label="120 &#8211; 125 mph" opacity="1.0"/>
              <ColorMapEntry color="#FD8F3D" quantity="130" label="125 &#8211; 130 mph" opacity="1.0"/>
              <ColorMapEntry color="#FC6E33" quantity="140" label="130 &#8211; 140 mph" opacity="1.0"/>
              <ColorMapEntry color="#FA4B29" quantity="145" label="140 &#8211; 145 mph" opacity="1.0"/>
              <ColorMapEntry color="#EC2E21" quantity="150" label="145 &#8211; 150 mph" opacity="1.0"/>
              <ColorMapEntry color="#DC151E" quantity="160" label="150 &#8211; 160 mph" opacity="1.0"/>
              <ColorMapEntry color="#C60624" quantity="170" label="160 &#8211; 170 mph" opacity="1.0"/>
              <ColorMapEntry color="#AA0026" quantity="175" label="170 &#8211; 175 mph" opacity="1.0"/>
              <ColorMapEntry color="#880026" quantity="180" label="175 &#8211; 180 mph" opacity="1.0"/>
              <ColorMapEntry color="#6A001F" quantity="200" label="180 &#8211; 200 mph" opacity="1.0"/>
              <ColorMapEntry color="#4D0017" quantity="300" label="&gt; 200 mph" opacity="1.0"/>
            </ColorMap>
          </RasterSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
