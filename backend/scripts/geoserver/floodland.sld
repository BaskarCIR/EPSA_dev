<?xml version="1.0" encoding="UTF-8"?>

<StyledLayerDescriptor version="1.0.0"
    xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd"
    xmlns="http://www.opengis.net/sld"
    xmlns:ogc="http://www.opengis.net/ogc"
    xmlns:xlink="http://www.w3.org/1999/xlink"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">

  <NamedLayer>
<Name>epsa:floodland</Name>

    <UserStyle>
<Title>Flood Hazard Zones</Title>

      <!-- ======================================== -->
<!-- RULE 1: X - 0.2 PCT ANNUAL CHANCE FLOOD -->
<!-- COLOR: LIGHT ORANGE -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>X_02_PCT_FLOOD</Name>
<Title>0.2 PCT ANNUAL CHANCE FLOOD HAZARD</Title>

          <ogc:Filter>
<ogc:And>
<ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>X</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>zone_subty</ogc:PropertyName>
<ogc:Literal>0.2 PCT ANNUAL CHANCE FLOOD HAZARD</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:And>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#FDBA74</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#000000</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>


      <!-- ======================================== -->
<!-- RULE 2: X - AREA OF MINIMAL FLOOD HAZARD -->
<!-- COLOR: LIGHT GREEN -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>X_MINIMAL_FLOOD_HAZARD</Name>
<Title>AREA OF MINIMAL FLOOD HAZARD</Title>

          <ogc:Filter>
<ogc:And>
<ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>X</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>zone_subty</ogc:PropertyName>
<ogc:Literal>AREA OF MINIMAL FLOOD HAZARD</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:And>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#A8DDB5</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#000000</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>


      <!-- ======================================== -->
<!-- RULE 3: X - REDUCED FLOOD RISK DUE TO LEVEE -->
<!-- COLOR: LIGHT PEACH -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>X_REDUCED_RISK_LEVEE</Name>
<Title>AREA WITH REDUCED FLOOD RISK DUE TO LEVEE</Title>

          <ogc:Filter>
<ogc:And>
<ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>X</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>zone_subty</ogc:PropertyName>
<ogc:Literal>AREA WITH REDUCED FLOOD RISK DUE TO LEVEE</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:And>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#FFD9B2</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#000000</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>


      <!-- ======================================== -->
<!-- RULE 4: X - AREA WITH RISK DUE TO LEVEE -->
<!-- COLOR: LIGHT CREAM -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>X_RISK_DUE_TO_LEVEE</Name>
<Title>AREA WITH RISK DUE TO LEVEE</Title>

          <ogc:Filter>
<ogc:And>
<ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>X</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>zone_subty</ogc:PropertyName>
<ogc:Literal>AREA WITH RISK DUE TO LEVEE</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:And>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#FBF7D5</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#000000</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>


      <!-- ======================================== -->
<!-- RULE 5: 1% ANNUAL CHANCE FLOOD ZONES -->
<!-- A, AO, AE, AH, V, VE -->
<!-- COLOR: LIGHT BLUE -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>1% Annual Chance Flood</Name>
<Title>1% Annual Chance Flood (A, AO, AE, AH, V, VE)</Title>
<Abstract>High risk flood zones with 1% annual chance of flooding.</Abstract>

          <ogc:Filter>
<ogc:Or>
<ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>A</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>AO</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>AE</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>AH</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>V</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>VE</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:Or>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#99CCFF</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-style">normal</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#FFFFFF</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>


      <!-- ======================================== -->
<!-- RULE 6: REDUCED RISK AREA - A99 -->
<!-- COLOR: GREY -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>Reduced Risk Area</Name>
<Title>Area With Reduced Risk (A99)</Title>
<Abstract>Area with reduced flood risk due to protective measures.</Abstract>

          <ogc:Filter>
<ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>A99</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#A0A7AC</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-style">normal</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#FFFFFF</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>


      <!-- ======================================== -->
<!-- RULE 7: UNDETERMINED AREA - D -->
<!-- COLOR: LIGHT YELLOW -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>Undetermined Area</Name>
<Title>Undetermined Area (D)</Title>
<Abstract>Flood hazard has not been studied in detail.</Abstract>

          <ogc:Filter>
<ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>D</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#FFFFCC</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-style">normal</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#000000</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>


      <!-- ======================================== -->
<!-- RULE 8: NULL / OPEN WATER / AREA NOT INCLUDED -->
<!-- COLOR: TEAL -->
<!-- ======================================== -->

      <FeatureTypeStyle>
<Rule>
<Name>area not included / Open Water</Name>
<Title>Area Not Included or Open Water</Title>
<Abstract>Area of undetermined flood hazard or open water.</Abstract>

          <ogc:Filter>
<ogc:Or>
<ogc:PropertyIsNull>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:PropertyIsNull>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>OPEN WATER</ogc:Literal>
</ogc:PropertyIsEqualTo>

              <ogc:PropertyIsEqualTo>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
<ogc:Literal>AREA NOT INCLUDED</ogc:Literal>
</ogc:PropertyIsEqualTo>
</ogc:Or>
</ogc:Filter>

          <PolygonSymbolizer>
<Fill>
<CssParameter name="fill">#268094</CssParameter>
<CssParameter name="fill-opacity">0.6</CssParameter>
</Fill>
</PolygonSymbolizer>

          <TextSymbolizer>
<Label>
<ogc:Function name="Concatenate">
<ogc:Literal>Zone </ogc:Literal>
<ogc:PropertyName>fld_zone</ogc:PropertyName>
</ogc:Function>
</Label>
<Font>
<CssParameter name="font-family">Arial</CssParameter>
<CssParameter name="font-size">12</CssParameter>
<CssParameter name="font-style">normal</CssParameter>
<CssParameter name="font-weight">bold</CssParameter>
</Font>
<LabelPlacement>
<PointPlacement>
<AnchorPoint>
<AnchorPointX>0.5</AnchorPointX>
<AnchorPointY>0.5</AnchorPointY>
</AnchorPoint>
</PointPlacement>
</LabelPlacement>
<Fill>
<CssParameter name="fill">#FFFFFF</CssParameter>
</Fill>
</TextSymbolizer>
</Rule>
</FeatureTypeStyle>

    </UserStyle>
</NamedLayer>
</StyledLayerDescriptor>
