<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0"
  xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>us_s_oil_and_gas_wells</Name>
    <UserStyle>
      <Title>Oil &amp; Gas Wells by Status</Title>
      <Abstract>State oil and gas regulator well records (CA CalGEM, MT BOG, UT SGID, WY WOGCC, AR). Status is read from src_attr ('well status' for CA/UT, 'status' for MT/WY, where WY uses WOGCC codes such as PO, PG, PA, SI) and grouped into Active / Producing, Shut-in / Idle, Permitted / Drilling, Plugged &amp; Abandoned and Permit Cancelled / Expired. Unmapped values fall into 'Other / status not reported'. Pink family around the app legend colour #E91E63 (Oil / Gas Well). Requires the GeoServer jsonPointer and in filter functions. Icons: upload oil_gas_well.svg from backend/scripts/geoserver/icons next to this style; each rule falls back to a same-coloured circle if the SVG is missing.</Abstract>
      <FeatureTypeStyle>
        <Rule>
          <Name>active</Name>
          <Title>Active / Producing Well</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/well status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Active</ogc:Literal>
                  <ogc:Literal>Producing</ogc:Literal>
                  <ogc:Literal>Producing oil or gas zone or lateral/Active Injection zone or lateral</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Producing</ogc:Literal>
                  <ogc:Literal>Active Injection</ogc:Literal>
                  <ogc:Literal>Completed</ogc:Literal>
                  <ogc:Literal>PO</ogc:Literal>
                  <ogc:Literal>PG</ogc:Literal>
                  <ogc:Literal>AI</ogc:Literal>
                  <ogc:Literal>WD</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="oil_gas_well.svg?fill=%23E91E63&amp;glyph=%23FFFFFF&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#E91E63</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>18</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>idle</Name>
          <Title>Shut-in / Idle Well</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/well status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Idle</ogc:Literal>
                  <ogc:Literal>Shut-in</ogc:Literal>
                  <ogc:Literal>Inactive</ogc:Literal>
                  <ogc:Literal>Temporarily-abandoned</ogc:Literal>
                  <ogc:Literal>Drilling Operations Suspended</ogc:Literal>
                  <ogc:Literal>Drilling Operations Suspended Conductor</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Shut In</ogc:Literal>
                  <ogc:Literal>Temporarily Abandoned</ogc:Literal>
                  <ogc:Literal>SI</ogc:Literal>
                  <ogc:Literal>TA</ogc:Literal>
                  <ogc:Literal>SO</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="oil_gas_well.svg?fill=%23F8BBD0&amp;glyph=%23880E4F&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#F8BBD0</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>16</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>permitted</Name>
          <Title>Permitted / Drilling Well</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/well status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>New</ogc:Literal>
                  <ogc:Literal>Approved Permit</ogc:Literal>
                  <ogc:Literal>New Permit</ogc:Literal>
                  <ogc:Literal>Drilling</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Permit to Drill</ogc:Literal>
                  <ogc:Literal>Spudded</ogc:Literal>
                  <ogc:Literal>Permitted Injection Well</ogc:Literal>
                  <ogc:Literal>AP</ogc:Literal>
                  <ogc:Literal>SP</ogc:Literal>
                  <ogc:Literal>DR</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="oil_gas_well.svg?fill=%23FFFFFF&amp;glyph=%23E91E63&amp;stroke=%23E91E63"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#FFFFFF</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#E91E63</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>16</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>plugged</Name>
          <Title>Plugged &amp; Abandoned Well</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/well status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Plugged</ogc:Literal>
                  <ogc:Literal>PluggedOnly</ogc:Literal>
                  <ogc:Literal>Plugged &amp; Abandoned</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>P&amp;A - Approved</ogc:Literal>
                  <ogc:Literal>Abandoned</ogc:Literal>
                  <ogc:Literal>Abandoned - Unapproved</ogc:Literal>
                  <ogc:Literal>PA</ogc:Literal>
                  <ogc:Literal>SR</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="oil_gas_well.svg?fill=%23616161&amp;glyph=%23FFFFFF&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#616161</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>16</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>not_drilled</Name>
          <Title>Permit Cancelled / Expired (not drilled)</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/well status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Canceled</ogc:Literal>
                  <ogc:Literal>Location Abandoned - APD rescinded</ogc:Literal>
                  <ogc:Literal>Returned APD (Unapproved)</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Expired, Not Released</ogc:Literal>
                  <ogc:Literal>EP</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="oil_gas_well.svg?fill=%23EEEEEE&amp;glyph=%239E9E9E&amp;stroke=%23BDBDBD"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#EEEEEE</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#BDBDBD</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>14</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>other</Name>
          <Title>Other / status not reported</Title>
          <ElseFilter/>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="oil_gas_well.svg?fill=%239E9E9E&amp;glyph=%23FFFFFF&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#9E9E9E</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>14</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
