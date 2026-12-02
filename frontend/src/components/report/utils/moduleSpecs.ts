/** Qcells Q.PEAK DUO XL-G11.3 / BFG at STC (datasheet 2023-02 Rev03, NA); the series stops at 585 W. */
export const XL_G11_STC: Record<number, { efficiency: string; vmpp: string; impp: string; voc: string; isc: string }> = {
  570: { efficiency: '20.8', vmpp: '44.44', impp: '12.83', voc: '53.50', isc: '13.50' },
  575: { efficiency: '21.0', vmpp: '44.66', impp: '12.87', voc: '53.53', isc: '13.52' },
  580: { efficiency: '21.2', vmpp: '44.88', impp: '12.92', voc: '53.56', isc: '13.55' },
  585: { efficiency: '21.4', vmpp: '45.10', impp: '12.97', voc: '53.59', isc: '13.57' },
};
