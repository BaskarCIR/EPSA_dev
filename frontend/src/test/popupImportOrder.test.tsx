import { describe, expect, it } from 'vitest';

/**
 * The report page loads the report map (and through it the popup formatters) before the main map's
 * hook. The popup base class used to import that hook, which imports the popups: loaded in this
 * order, a popup class was evaluated before its base class ("Cannot access 'BasePopupMultiple'
 * before initialization").
 */
describe('popup modules load from the report map first', () => {
  it('defines the popup classes', { timeout: 120_000 }, async () => {
    await import('@/components/report/utils/useSectionLayers');
    const { RetailTerritoriesPopup } = await import('@/components/map/popup/RetailTerritoriesPopup');
    const { BasePopupMultiple } = await import('@/components/map/BasePopupMultiple');
    const { useLayerManager } = await import('@/components/map/hooks/useLayerManager');
    expect(typeof RetailTerritoriesPopup).toBe('function');
    expect(Object.getPrototypeOf(RetailTerritoriesPopup)).toBe(BasePopupMultiple);
    expect(typeof useLayerManager).toBe('function');
  });
});
