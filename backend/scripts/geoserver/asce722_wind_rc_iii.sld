<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0"
  xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>ASCE722_Wind_RC_I_IV_Vmph</Name>
    <UserStyle>
      <Name>asce722_wind_rc_iii</Name>
      <Title>ASCE 7-22 Basic Wind Speed - Risk Category III (MRI 1,700 yr, mph)</Title>
      <Abstract>Band 3 of the 4-band ASCE 7-22 wind coverage (band n = Risk Category n). 3-second gust at 33 ft, Exposure C. Class breaks are shared by all four Risk Category styles so maps are comparable. Generated from app/services/asce_wind.py WIND_SPEED_CLASSES.</Abstract>
      <FeatureTypeStyle>
        <Rule>
          <RasterSymbolizer>
            <Opacity>1.0</Opacity>
            <ChannelSelection>
              <GrayChannel>
                <SourceChannelName>3</SourceChannelName>
              </GrayChannel>
            </ChannelSelection>
            <ColorMap type="intervals">
              <ColorMapEntry color="#000000" quantity="0" label="" opacity="0.0"/>
              <ColorMapEntry color="#FFFFE5" quantity="90" label="&lt; 90 mph" opacity="1.0"/>
              <ColorMapEntry color="#FFFFCC" quantity="95" label="90 – 95 mph" opacity="1.0"/>
              <ColorMapEntry color="#FFF5B3" quantity="100" label="95 – 100 mph" opacity="1.0"/>
              <ColorMapEntry color="#FFEA9B" quantity="105" label="100 – 105 mph" opacity="1.0"/>
              <ColorMapEntry color="#FEDF83" quantity="110" label="105 – 110 mph" opacity="1.0"/>
              <ColorMapEntry color="#FECF6C" quantity="115" label="110 – 115 mph" opacity="1.0"/>
              <ColorMapEntry color="#FEB954" quantity="120" label="115 – 120 mph" opacity="1.0"/>
              <ColorMapEntry color="#FEA446" quantity="125" label="120 – 125 mph" opacity="1.0"/>
              <ColorMapEntry color="#FD8F3D" quantity="130" label="125 – 130 mph" opacity="1.0"/>
              <ColorMapEntry color="#FC6E33" quantity="140" label="130 – 140 mph" opacity="1.0"/>
              <ColorMapEntry color="#FA4B29" quantity="145" label="140 – 145 mph" opacity="1.0"/>
              <ColorMapEntry color="#EC2E21" quantity="150" label="145 – 150 mph" opacity="1.0"/>
              <ColorMapEntry color="#DC151E" quantity="160" label="150 – 160 mph" opacity="1.0"/>
              <ColorMapEntry color="#C60624" quantity="170" label="160 – 170 mph" opacity="1.0"/>
              <ColorMapEntry color="#AA0026" quantity="175" label="170 – 175 mph" opacity="1.0"/>
              <ColorMapEntry color="#880026" quantity="180" label="175 – 180 mph" opacity="1.0"/>
              <ColorMapEntry color="#6A001F" quantity="200" label="180 – 200 mph" opacity="1.0"/>
              <ColorMapEntry color="#4D0017" quantity="250" label="200 – 250 mph" opacity="1.0"/>
              <ColorMapEntry color="#33000F" quantity="400" label="&gt; 250 mph" opacity="1.0"/>
            </ColorMap>
          </RasterSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
